/**
 * Resilient cross-browser PDF.js loader for Folio:
 * 1. Uses `pdfjs-dist/legacy/build/pdf.mjs` + `pdfjs-dist/legacy/build/pdf.worker.min.mjs`
 *    so built-in core-js polyfills cover ES2024–ES2026 APIs (Map.prototype.getOrInsertComputed,
 *    Promise.withResolvers, Float16Array, etc.) on Chrome < 144, iOS/iPadOS Safari 16–18,
 *    Android WebView, and desktop browsers alike.
 * 2. Enforces a worker startup timeout and automatically falls back to an in-thread
 *    `globalThis.pdfjsWorker` execution path if Module Web Workers are blocked or unsupported.
 * 3. Configures `disableWorkerRendering: true`, `isEvalSupported: false`, and
 *    `useSystemFonts: true` for crisp CJK/Math rendering with minimal worker failure modes.
 */

export interface PdfViewportLike {
  width: number;
  height: number;
}

export interface PdfRenderTaskLike {
  promise: Promise<void>;
  cancel: () => void;
}

export interface PdfPageLike {
  getViewport: (opts: { scale: number }) => PdfViewportLike;
  render: (opts: {
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfViewportLike;
    canvas: HTMLCanvasElement;
  }) => PdfRenderTaskLike;
  getTextContent: () => Promise<{ items: Array<{ str?: string } | Record<string, unknown>> }>;
}

export interface PdfDocLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageLike>;
  destroy?: () => Promise<void>;
}

interface PdfLoadingTaskLike {
  promise: Promise<PdfDocLike>;
  destroy?: () => Promise<void>;
}

interface PdfJsModuleLike {
  GlobalWorkerOptions: {
    workerSrc: string;
  };
  getDocument: (params: Record<string, unknown>) => PdfLoadingTaskLike;
}

const LEGACY_WORKER_URL = new URL(
  'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

let cachedPdfJs: PdfJsModuleLike | null = null;
let forceInThreadWorker = false;

async function getPdfJs(): Promise<PdfJsModuleLike> {
  if (cachedPdfJs) return cachedPdfJs;
  const mod = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsModuleLike;
  mod.GlobalWorkerOptions.workerSrc = LEGACY_WORKER_URL;
  cachedPdfJs = mod;
  return mod;
}

async function ensureMainThreadWorkerReady(): Promise<void> {
  const g = globalThis as unknown as {
    pdfjsWorker?: { WorkerMessageHandler?: unknown };
  };
  if (g.pdfjsWorker?.WorkerMessageHandler) return;
  const workerMod = (await import(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs'
  )) as unknown as { WorkerMessageHandler?: unknown };
  if (workerMod?.WorkerMessageHandler) {
    g.pdfjsWorker = workerMod;
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function toFreshBytes(input: ArrayBuffer | Uint8Array): Uint8Array {
  if (input instanceof Uint8Array) {
    return new Uint8Array(input);
  }
  return new Uint8Array(input.slice(0));
}

export interface LoadPdfOptions {
  timeoutMs?: number;
  onStatus?: (message: string) => void;
  signal?: AbortSignal;
}

/**
 * Load a PDF from an ArrayBuffer or Uint8Array with automatic worker-to-in-thread fallback.
 */
export async function loadPdfDocument(
  source: ArrayBuffer | Uint8Array,
  options: LoadPdfOptions = {}
): Promise<PdfDocLike> {
  const { timeoutMs = 15000, onStatus, signal } = options;

  if (signal?.aborted) {
    throw new Error('PDF 加载已取消');
  }

  onStatus?.('正在初始化 PDF 渲染引擎…');
  const pdfjsLib = await getPdfJs();

  if (signal?.aborted) {
    throw new Error('PDF 加载已取消');
  }

  const openOnce = async (attemptTimeoutMs: number): Promise<PdfDocLike> => {
    const bytes = toFreshBytes(source);
    const task = pdfjsLib.getDocument({
      data: bytes,
      isEvalSupported: false,
      useSystemFonts: true,
      disableWorkerRendering: true,
      verbosity: 0,
    });

    const onAbort = () => {
      try {
        if (typeof task.destroy === 'function') void task.destroy();
      } catch {
        // ignore
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const doc = await withTimeout(
        task.promise,
        attemptTimeoutMs,
        'PDF 渲染线程启动超时'
      );
      if (signal?.aborted) {
        if (typeof doc.destroy === 'function') void doc.destroy();
        throw new Error('PDF 加载已取消');
      }
      return doc;
    } catch (err) {
      try {
        if (typeof task.destroy === 'function') void task.destroy();
      } catch {
        // ignore
      }
      throw err;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  };

  if (forceInThreadWorker) {
    onStatus?.('正在使用兼容模式解析 PDF…');
    await ensureMainThreadWorkerReady();
    return openOnce(timeoutMs);
  }

  try {
    onStatus?.('正在解析 PDF 文档结构…');
    return await openOnce(timeoutMs);
  } catch (primaryErr) {
    if (signal?.aborted) throw primaryErr;

    // Don't retry with fallback if the PDF itself is password-protected or corrupted
    const errName = (primaryErr as { name?: string })?.name || '';
    const errMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    if (
      errName === 'PasswordException' ||
      errName === 'InvalidPDFException' ||
      /invalid pdf|password/i.test(errMsg)
    ) {
      throw primaryErr;
    }

    // Fallback to in-thread worker (handles restricted WebViews, CSP worker blocks, or worker startup stalls)
    onStatus?.('正在切换兼容模式加载 PDF…');
    try {
      await ensureMainThreadWorkerReady();
      forceInThreadWorker = true;
      return await openOnce(timeoutMs);
    } catch {
      throw new Error(
        `PDF 加载失败（${errMsg || '渲染引擎未能就绪'}）。请点击「重试加载」或使用浏览器直接打开原件。`
      );
    }
  }
}

/**
 * Quietly warm up the PDF engine & worker into browser/SW cache during idle time
 * so opening any PDF later feels instant even on slow networks.
 */
export function prewarmPdfEngine(): void {
  if (typeof window === 'undefined') return;
  const run = () => {
    void getPdfJs().catch(() => {});
    if (typeof fetch === 'function') {
      void fetch(LEGACY_WORKER_URL, { credentials: 'same-origin' }).catch(() => {});
    }
  };
  const win = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(run, { timeout: 4000 });
  } else {
    window.setTimeout(run, 1800);
  }
}
