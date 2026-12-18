import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  ExternalLink,
  FilePlus2,
  FileText,
  ImageDown,
  Loader2,
  RotateCw,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AnnotationLayer,
  InkStroke,
  InsertedPage,
  PaperTemplate,
  TextNoteBox,
} from '../types';
import { exportAnnotatedPageToPng, type InkToolbarState } from '../lib/ink';
import { formatFileSize } from '../lib/media';
import {
  loadPdfDocument,
  type PdfDocLike,
  type PdfRenderTaskLike,
} from '../lib/pdfLoader';
import { InkPageOverlay } from './InkPageOverlay';

interface PdfPageCanvasProps {
  pdfDoc: PdfDocLike;
  fileName: string;
  pageNumber: number;
  targetWidth: number;
  zoom: number;
  layer?: AnnotationLayer;
  toolbar: InkToolbarState;
  registerPageEl: (pageNumber: number, el: HTMLDivElement | null) => void;
  onBecomeVisiblePage: (pageNumber: number) => void;
  onCommitLayer: (
    targetKey: string,
    nextStrokes: InkStroke[],
    nextTextBoxes: TextNoteBox[]
  ) => void;
  onInsertAfter: (afterPage: number, template: PaperTemplate) => void;
}

function PdfPageCard({
  pdfDoc,
  fileName,
  pageNumber,
  targetWidth,
  zoom,
  layer,
  toolbar,
  registerPageEl,
  onBecomeVisiblePage,
  onCommitLayer,
  onInsertAfter,
}: PdfPageCanvasProps) {
  const [visible, setVisible] = useState(pageNumber <= 3);
  const [rendered, setRendered] = useState(false);
  const [pageError, setPageError] = useState('');
  const [retrySeq, setRetrySeq] = useState(0);
  const [insertMenuOpen, setInsertMenuOpen] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Serialize render tasks per canvas so ResizeObserver / zoom NEVER triggers
  // "Cannot use the same canvas during multiple render() operations" in PDF.js.
  const activeRenderTaskRef = useRef<PdfRenderTaskLike | null>(null);
  const renderQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    registerPageEl(pageNumber, cardRef.current);
    return () => registerPageEl(pageNumber, null);
  }, [pageNumber, registerPageEl]);

  // Lazy-activate pages within 700px of viewport for buttery smooth scrolling on large PDFs
  useEffect(() => {
    const el = cardRef.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '700px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  // Track active reading page for live header indicator
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onBecomeVisiblePage(pageNumber);
        }
      },
      { threshold: 0.45 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [pageNumber, onBecomeVisiblePage]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;

    // Cancel any in-flight render on this canvas before queuing the new render
    if (activeRenderTaskRef.current) {
      try {
        activeRenderTaskRef.current.cancel();
      } catch {
        // ignore cancel error
      }
    }

    const run = renderQueueRef.current
      .catch(() => {})
      .then(async () => {
        if (cancelled || !canvasRef.current) return;
        try {
          setPageError('');
          const page = await pdfDoc.getPage(pageNumber);
          if (cancelled || !canvasRef.current) return;

          const baseViewport = page.getViewport({ scale: 1 });
          const fitScale = Math.min(2.2, Math.max(260, targetWidth) / baseViewport.width);
          const displayScale = fitScale * zoom;
          const dpr = Math.min(window.devicePixelRatio || 1, 2);

          const cssViewport = page.getViewport({ scale: displayScale });
          const renderViewport = page.getViewport({ scale: displayScale * dpr });

          const canvas = canvasRef.current;
          canvas.width = Math.round(renderViewport.width);
          canvas.height = Math.round(renderViewport.height);
          canvas.style.width = `${Math.round(cssViewport.width)}px`;
          canvas.style.height = `${Math.round(cssViewport.height)}px`;

          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          const task = page.render({
            canvasContext: ctx,
            viewport: renderViewport,
            canvas,
          });
          activeRenderTaskRef.current = task;
          await task.promise;
          if (!cancelled) {
            setRendered(true);
            setPageError('');
          }
        } catch (err) {
          if (cancelled) return;
          const name = (err as { name?: string })?.name || '';
          if (name === 'RenderingCancelledException') return;
          setPageError('本页渲染受阻，点此重试');
        } finally {
          activeRenderTaskRef.current = null;
        }
      });

    renderQueueRef.current = run;

    return () => {
      cancelled = true;
      if (activeRenderTaskRef.current) {
        try {
          activeRenderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, targetWidth, zoom, visible, retrySeq]);

  const targetKey = `pdf:page-${pageNumber}`;
  const strokes = layer?.strokes || [];
  const textBoxes = layer?.textBoxes || [];
  const markCount = strokes.length + textBoxes.length;

  const baseName = fileName.replace(/\.pdf$/i, '').slice(0, 32);

  return (
    <div className="np-page-unit" ref={cardRef}>
      <div className="np-page-sheet">
        <InkPageOverlay
          targetKey={targetKey}
          strokes={strokes}
          textBoxes={textBoxes}
          toolbar={toolbar}
          lightPaper
          onCommitLayer={onCommitLayer}
        >
          <div className="pdf-canvas-wrap">
            <canvas ref={canvasRef} className="pdf-page-canvas" />
            {!rendered && (
              <div className="pdf-page-placeholder">
                {pageError ? (
                  <button
                    type="button"
                    className="secondary-btn"
                    style={{ minHeight: 34, padding: '0 12px', fontSize: 12.5 }}
                    onClick={() => setRetrySeq((n) => n + 1)}
                  >
                    <RotateCw size={13} />
                    <span>{pageError}</span>
                  </button>
                ) : (
                  <>
                    <Loader2 size={18} className="spin" />
                    <span>第 {pageNumber} 页</span>
                  </>
                )}
              </div>
            )}
          </div>
        </InkPageOverlay>
      </div>

      {/* Subtle page footer: page info + export PNG + clear page + insert study note page */}
      <div className="np-page-footer">
        <span className="np-page-num">
          第 {pageNumber} 页{markCount > 0 ? ` · ${markCount} 处批注` : ''}
        </span>

        <div className="np-page-footer-actions">
          {rendered && (
            <button
              type="button"
              className="np-insert-btn"
              onClick={() =>
                exportAnnotatedPageToPng(
                  canvasRef.current,
                  strokes,
                  textBoxes,
                  `${baseName}-第${pageNumber}页批注.png`
                )
              }
              title="将本页 PDF 与手写批注合成为高清 PNG 保存"
            >
              <ImageDown size={12} />
              <span>存批注图</span>
            </button>
          )}

          {markCount > 0 && (
            <button
              type="button"
              className="np-insert-btn is-danger"
              onClick={() => {
                if (window.confirm(`清空第 ${pageNumber} 页的全部手写与文字批注？`)) {
                  onCommitLayer(targetKey, [], []);
                }
              }}
              title="清空本页全部批注"
            >
              <Eraser size={12} />
              <span>清空本页</span>
            </button>
          )}

          <div className="np-insert-anchor">
            <button
              type="button"
              className="np-insert-btn"
              onClick={() => setInsertMenuOpen((v) => !v)}
              title="在此页后插入一页空白/横线/点阵笔记纸（像笔记+一样扩展推导）"
            >
              <FilePlus2 size={12} />
              <span>插入笔记页</span>
            </button>

            {insertMenuOpen && (
              <div className="np-insert-menu" role="menu">
                {(
                  [
                    ['lined', '横线纸'],
                    ['dotted', '点阵纸'],
                    ['grid', '方格纸'],
                    ['blank', '纯白纸'],
                  ] as const
                ).map(([tpl, label]) => (
                  <button
                    key={tpl}
                    type="button"
                    role="menuitem"
                    className="np-insert-opt"
                    onClick={() => {
                      onInsertAfter(pageNumber, tpl);
                      setInsertMenuOpen(false);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface PdfAnnotatorProps {
  blob: Blob;
  data?: ArrayBuffer;
  fileName: string;
  sizeBytes: number;
  downloadUrl: string;
  layersByKey: Record<string, AnnotationLayer>;
  insertedPages: InsertedPage[];
  toolbar: InkToolbarState;
  onCommitLayer: (
    targetKey: string,
    nextStrokes: InkStroke[],
    nextTextBoxes: TextNoteBox[]
  ) => void;
  onInsertPage: (afterPdfPage: number, template: PaperTemplate) => void;
  onDeleteInsertedPage: (pageId: string) => void;
}

/**
 * Notes+ (笔记+) style continuous vertical multi-page PDF workspace:
 * - Uses resilient legacy PDF.js loader with automatic in-thread worker fallback
 * - Serializes per-page canvas rendering so rapid resizes/zooms never lock up
 * - Live active page tracker + quick jump pager (上一页 / 第 X / N 页 / 下一页)
 * - Supports exporting any annotated page as high-DPI PNG, clearing a single page, and inserting lined/dotted/grid/blank note pages
 */
export function PdfAnnotator({
  blob,
  data,
  fileName,
  sizeBytes,
  downloadUrl,
  layersByKey,
  insertedPages,
  toolbar,
  onCommitLayer,
  onInsertPage,
  onDeleteInsertedPage,
}: PdfAnnotatorProps) {
  const [docState, setDocState] = useState<{
    key: string;
    doc: PdfDocLike | null;
    numPages: number;
    error: string;
  }>({ key: '', doc: null, numPages: 0, error: '' });
  const [activePage, setActivePage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [stageWidth, setStageWidth] = useState(760);
  const [loadingStatus, setLoadingStatus] = useState('正在初始化 PDF 页面…');
  const [reloadNonce, setReloadNonce] = useState(0);

  const currentDocKey = `${fileName}:${sizeBytes}:${downloadUrl}:${reloadNonce}`;
  const isCurrent = docState.key === currentDocKey;
  const pdfDoc = isCurrent ? docState.doc : null;
  const numPages = isCurrent ? docState.numPages : 0;
  const error = isCurrent ? docState.error : '';
  const loadingDoc = !isCurrent;

  const viewportRef = useRef<HTMLDivElement>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());

  const registerPageEl = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageElsRef.current.set(pageNumber, el);
    } else {
      pageElsRef.current.delete(pageNumber);
    }
  }, []);

  const jumpToPage = (targetPage: number) => {
    if (numPages <= 0) return;
    const clamped = Math.max(1, Math.min(numPages, targetPage));
    setActivePage(clamped);
    const el = pageElsRef.current.get(clamped);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Track container width for crisp responsive page fitting (ignore tiny sub-4px jitter)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.max(280, Math.min(920, Math.round(el.clientWidth - 28)));
      setStageWidth((prev) => (Math.abs(prev - next) >= 4 ? next : prev));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load PDF document from IndexedDB ArrayBuffer / Blob via resilient loader
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let loadedDoc: PdfDocLike | null = null;

    (async () => {
      try {
        const buffer = data instanceof ArrayBuffer ? data : await blob.arrayBuffer();
        if (!active) return;
        const doc = await loadPdfDocument(buffer, {
          timeoutMs: 15000,
          signal: controller.signal,
          onStatus: (msg) => {
            if (active) setLoadingStatus(msg);
          },
        });
        if (!active) {
          if (typeof doc.destroy === 'function') void doc.destroy();
          return;
        }
        loadedDoc = doc;
        setDocState({ key: currentDocKey, doc, numPages: doc.numPages, error: '' });
        setActivePage(1);
      } catch (err) {
        if (active && !controller.signal.aborted) {
          setDocState({
            key: currentDocKey,
            doc: null,
            numPages: 0,
            error:
              err instanceof Error
                ? err.message
                : 'PDF 加载失败，可点击重试或直接用浏览器打开原件查看。',
          });
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
      try {
        if (loadedDoc && typeof loadedDoc.destroy === 'function') {
          void loadedDoc.destroy();
        }
      } catch {
        // ignore cleanup errors
      }
    };
  }, [blob, data, currentDocKey]);

  const pageNumbers = Array.from({ length: numPages }, (_, i) => i + 1);
  const baseName = fileName.replace(/\.pdf$/i, '').slice(0, 32);

  return (
    <section className="np-pdf-workspace" aria-label={`PDF 笔记工作台：${fileName}`}>
      {/* Slim Header Bar: filename, quick page jump, zoom, download */}
      <div className="pdf-reader-bar">
        <div className="attachment-file-meta">
          <FileText size={15} />
          <span className="attachment-file-name" title={fileName}>
            {fileName}
          </span>
          <span className="attachment-file-size">{formatFileSize(sizeBytes)}</span>
        </div>

        <div className="pdf-controls">
          {numPages > 0 && (
            <div className="pdf-pager" aria-label="PDF 页码导航">
              <button
                type="button"
                className="ink-icon-btn"
                disabled={activePage <= 1}
                onClick={() => jumpToPage(activePage - 1)}
                aria-label="上一页"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="pdf-page-indicator">
                {activePage} / {numPages}
              </span>
              <button
                type="button"
                className="ink-icon-btn"
                disabled={activePage >= numPages}
                onClick={() => jumpToPage(activePage + 1)}
                aria-label="下一页"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}

          <div className="pdf-zoom-group">
            <button
              type="button"
              className="ink-icon-btn"
              disabled={zoom <= 0.75}
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
              aria-label="缩小页面"
              title="缩小页面"
            >
              <ZoomOut size={14} />
            </button>
            <span className="pdf-zoom-label">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="ink-icon-btn"
              disabled={zoom >= 1.9}
              onClick={() => setZoom((z) => Math.min(1.9, Number((z + 0.15).toFixed(2))))}
              aria-label="放大页面"
              title="放大页面"
            >
              <ZoomIn size={14} />
            </button>
          </div>

          <a
            href={downloadUrl}
            download={fileName}
            className="secondary-btn"
            style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
          >
            <Download size={13} />
            <span>原件</span>
          </a>
        </div>
      </div>

      {error && (
        <div
          className="notice-banner error"
          style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}
        >
          <div>{error}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="secondary-btn"
              style={{ minHeight: 32, padding: '0 12px', fontSize: 12.5 }}
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              <RotateCw size={13} />
              <span>重试加载</span>
            </button>
            <a
              href={downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="secondary-btn"
              style={{ minHeight: 32, padding: '0 12px', fontSize: 12.5 }}
            >
              <ExternalLink size={13} />
              <span>用浏览器直接打开原件</span>
            </a>
          </div>
        </div>
      )}

      {/* Continuous Vertical Paper Stack (Notes+ Style) */}
      <div className="np-paper-stream" ref={viewportRef}>
        {loadingDoc ? (
          <div className="pdf-loading-box">
            <Loader2 size={20} className="spin" />
            <span>{loadingStatus}</span>
          </div>
        ) : !pdfDoc ? null : (
          pageNumbers.map((pageNum) => {
            const extraAfter = insertedPages.filter((p) => p.afterPdfPage === pageNum);
            return (
              <div key={`pdf-group-${pageNum}`} className="np-page-group">
                <PdfPageCard
                  pdfDoc={pdfDoc}
                  fileName={fileName}
                  pageNumber={pageNum}
                  targetWidth={stageWidth}
                  zoom={zoom}
                  layer={layersByKey[`pdf:page-${pageNum}`]}
                  toolbar={toolbar}
                  registerPageEl={registerPageEl}
                  onBecomeVisiblePage={setActivePage}
                  onCommitLayer={onCommitLayer}
                  onInsertAfter={onInsertPage}
                />

                {extraAfter.map((extra) => {
                  const extraKey = `extra:${extra.id}`;
                  const extraLayer = layersByKey[extraKey];
                  const extraStrokes = extraLayer?.strokes || [];
                  const extraBoxes = extraLayer?.textBoxes || [];
                  const extraMarks = extraStrokes.length + extraBoxes.length;
                  const pageW = Math.round(stageWidth * zoom);
                  const pageH = Math.round(pageW * 1.414);
                  return (
                    <div key={extra.id} className="np-page-unit">
                      <div className="np-page-sheet">
                        <InkPageOverlay
                          targetKey={extraKey}
                          strokes={extraStrokes}
                          textBoxes={extraBoxes}
                          toolbar={toolbar}
                          lightPaper
                          onCommitLayer={onCommitLayer}
                        >
                          <div
                            className={`np-blank-paper is-${extra.template}`}
                            style={{ width: `${pageW}px`, height: `${pageH}px` }}
                            aria-label="插入的手写笔记页"
                          />
                        </InkPageOverlay>
                      </div>
                      <div className="np-page-footer">
                        <span className="np-page-num">
                          插入笔记页（{extra.template === 'lined' ? '横线' : extra.template === 'dotted' ? '点阵' : extra.template === 'grid' ? '方格' : '纯白'}）
                          {extraMarks > 0 ? ` · ${extraMarks} 处笔迹` : ''}
                        </span>
                        <div className="np-page-footer-actions">
                          {extraMarks > 0 && (
                            <button
                              type="button"
                              className="np-insert-btn"
                              onClick={() =>
                                exportAnnotatedPageToPng(
                                  null,
                                  extraStrokes,
                                  extraBoxes,
                                  `${baseName}-插页笔记.png`,
                                  extra.template === 'blank' ? 'white' : extra.template
                                )
                              }
                            >
                              <ImageDown size={12} />
                              <span>存笔记图</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="np-insert-btn is-danger"
                            onClick={() => onDeleteInsertedPage(extra.id)}
                            title="删除此插入笔记页"
                          >
                            <Trash2 size={12} />
                            <span>删除此页</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
