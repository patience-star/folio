import { loadPdfDocument, type PdfDocLike } from './pdfLoader';

export const MAX_UPLOAD_MB = 100;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
export const MAX_IMAGES_PER_ITEM = 10;

export interface CompressedImageResult {
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  sizeKB: number;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function assertFileSizeAllowed(file: File): void {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `文件「${file.name}」体积为 ${formatFileSize(file.size)}，超过了单文件上限 ${MAX_UPLOAD_MB} MB。`
    );
  }
}

/**
 * Compress phone/tablet camera photos or dense textbook pages up to 2048px
 * so math formulas stay razor-sharp while keeping storage & transfer sleek.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 2048,
  quality = 0.85
): Promise<CompressedImageResult> {
  assertFileSizeAllowed(file);
  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(imageUrl);
    let { width, height } = img;

    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器不支持 Canvas 图像压缩');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const mimeType = 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, quality);
    const sizeKB = Math.max(1, Math.round((dataUrl.length * 3) / 4 / 1024));

    return { dataUrl, mimeType, width, height, sizeKB };
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export interface ProcessedDocumentResult {
  extractedText: string;
  summaryInfo: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  blob: Blob;
}

const MAX_EXTRACTED_CHARS = 180_000;

/**
 * Universal in-browser study document parser supporting up to 100 MB:
 * PDF (up to 120 pages), DOCX (Word), PPTX (PowerPoint slides), EPUB (eBooks),
 * Markdown, TXT, HTML, CSV, JSON, LaTeX, and source code files.
 */
export async function processDocumentFile(
  file: File,
  onProgress?: (msg: string) => void
): Promise<ProcessedDocumentResult> {
  assertFileSizeAllowed(file);
  const name = file.name;
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const sizeLabel = formatFileSize(file.size);

  if (ext === 'pdf' || file.type === 'application/pdf') {
    const { text, pageCount, parsedPages } = await extractPdfText(file, 40, onProgress);
    const summaryInfo = text
      ? `PDF · ${sizeLabel} · 已提取 ${parsedPages}/${pageCount} 页文本（完整原件已存本地大附件库，可全页手写批注）`
      : `PDF · ${sizeLabel} · ${pageCount ? `共 ${pageCount} 页` : '原件已就绪'}（可直接全页手写批注或交给多模态 AI 识别）`;
    return {
      extractedText: text.slice(0, MAX_EXTRACTED_CHARS),
      summaryInfo,
      mimeType: 'application/pdf',
      fileName: name,
      sizeBytes: file.size,
      blob: file,
    };
  }

  if (ext === 'docx') {
    onProgress?.('正在解析 Word 文档 (.docx)…');
    const text = await extractDocxText(file);
    return {
      extractedText: text.slice(0, MAX_EXTRACTED_CHARS),
      summaryInfo: `Word 文档 · ${sizeLabel} · 已提取 ${text.length.toLocaleString()} 字`,
      mimeType:
        file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      fileName: name,
      sizeBytes: file.size,
      blob: file,
    };
  }

  if (ext === 'pptx') {
    onProgress?.('正在解析 PPT 课件 (.pptx)…');
    const { text, slideCount } = await extractPptxText(file);
    return {
      extractedText: text.slice(0, MAX_EXTRACTED_CHARS),
      summaryInfo: `PPT 课件 · ${sizeLabel} · 共提取 ${slideCount} 页幻灯片`,
      mimeType:
        file.type || 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      fileName: name,
      sizeBytes: file.size,
      blob: file,
    };
  }

  if (ext === 'epub') {
    onProgress?.('正在解析 EPUB 电子书…');
    const { text, chapterCount } = await extractEpubText(file);
    return {
      extractedText: text.slice(0, MAX_EXTRACTED_CHARS),
      summaryInfo: `EPUB 电子书 · ${sizeLabel} · 已提取 ${chapterCount} 章节`,
      mimeType: file.type || 'application/epub+zip',
      fileName: name,
      sizeBytes: file.size,
      blob: file,
    };
  }

  // Plain text, Markdown, HTML, CSV, JSON, LaTeX, and source code
  onProgress?.('正在读取文本内容…');
  let rawText = await file.text();
  if (ext === 'html' || ext === 'htm') {
    rawText = stripHtmlToText(rawText);
  }
  const trimmed = rawText.trim().slice(0, MAX_EXTRACTED_CHARS);
  return {
    extractedText: trimmed,
    summaryInfo: `${ext.toUpperCase() || '文档'} · ${sizeLabel} · 已读取 ${trimmed.length.toLocaleString()} 字`,
    mimeType: file.type || 'text/plain',
    fileName: name,
    sizeBytes: file.size,
    blob: file,
  };
}

async function extractPdfText(
  file: File,
  maxPages = 40,
  onProgress?: (msg: string) => void
): Promise<{ text: string; pageCount: number; parsedPages: number }> {
  const arrayBuffer = await file.arrayBuffer();
  let pdf: PdfDocLike | null = null;
  try {
    pdf = await loadPdfDocument(arrayBuffer, {
      timeoutMs: 12000,
      onStatus: onProgress,
    });
    const pageCount = pdf.numPages;
    const limit = Math.min(pageCount, maxPages);

    const pages: string[] = [];
    let totalChars = 0;
    let parsedPages = 0;
    const deadline = Date.now() + 8000;

    for (let i = 1; i <= limit; i++) {
      if (i > 1 && Date.now() > deadline) break;
      if (i === 1 || i % 5 === 0 || i === limit) {
        onProgress?.(`正在提取 PDF 文本（第 ${i}/${limit} 页）…`);
      }
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((it) => (typeof it.str === 'string' ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      parsedPages = i;
      if (pageText) {
        pages.push(`[第 ${i} 页]\n${pageText}`);
        totalChars += pageText.length;
        if (totalChars >= MAX_EXTRACTED_CHARS) break;
      }
    }

    let text = pages.join('\n\n');
    if (pageCount > parsedPages && text) {
      text += `\n\n（全文共 ${pageCount} 页，已快速提取前 ${parsedPages} 页文本；原件完整保留可全页浏览批注）`;
    }
    return { text, pageCount, parsedPages };
  } catch {
    return { text: '', pageCount: 0, parsedPages: 0 };
  } finally {
    if (pdf && typeof pdf.destroy === 'function') {
      void pdf.destroy().catch(() => {});
    }
  }
}

async function extractDocxText(file: File): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) throw new Error('未能读取 Word 文档正文（请确认是 .docx 格式）');

  const parser = new DOMParser();
  const xml = parser.parseFromString(docXml, 'application/xml');
  const paragraphs = Array.from(xml.getElementsByTagName('w:p'));
  const lines = paragraphs
    .map((p) =>
      Array.from(p.getElementsByTagName('w:t'))
        .map((t) => t.textContent || '')
        .join('')
        .trim()
    )
    .filter(Boolean);
  return lines.join('\n\n');
}

async function extractPptxText(file: File): Promise<{ text: string; slideCount: number }> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml$/)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml$/)?.[1] || 0);
      return na - nb;
    });

  if (slidePaths.length === 0) {
    throw new Error('未在 PPTX 中找到幻灯片正文');
  }

  const parser = new DOMParser();
  const slides: string[] = [];

  for (let i = 0; i < slidePaths.length; i++) {
    const xmlStr = await zip.file(slidePaths[i])?.async('string');
    if (!xmlStr) continue;
    const xml = parser.parseFromString(xmlStr, 'application/xml');
    const texts = Array.from(xml.getElementsByTagName('a:t'))
      .map((t) => (t.textContent || '').trim())
      .filter(Boolean);
    if (texts.length) {
      slides.push(`[第 ${i + 1} 页幻灯片]\n${texts.join('\n')}`);
    }
  }

  return { text: slides.join('\n\n'), slideCount: slidePaths.length };
}

async function extractEpubText(file: File): Promise<{ text: string; chapterCount: number }> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());

  const htmlPaths = Object.keys(zip.files)
    .filter((p) => /\.(xhtml|html|htm)$/i.test(p) && !/nav|toc/i.test(p.split('/').pop() || ''))
    .sort();

  const chapters: string[] = [];
  let totalChars = 0;

  for (const path of htmlPaths) {
    const raw = await zip.file(path)?.async('string');
    if (!raw) continue;
    const cleaned = stripHtmlToText(raw);
    if (cleaned.length > 20) {
      chapters.push(cleaned);
      totalChars += cleaned.length;
      if (totalChars >= MAX_EXTRACTED_CHARS) break;
    }
  }

  return { text: chapters.join('\n\n---\n\n'), chapterCount: chapters.length };
}

function stripHtmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
  return (doc.body?.textContent || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function fetchWebPageText(url: string): Promise<{ title?: string; content: string }> {
  const normalized = url.trim();
  if (!/^https?:\/\//i.test(normalized)) {
    throw new Error('请输入以 http:// 或 https:// 开头的完整链接');
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(`https://r.jina.ai/${normalized}`, {
      headers: { Accept: 'text/plain' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`抓取失败（HTTP ${res.status}），可手动复制正文粘贴`);
    }
    const text = (await res.text()).trim();
    if (!text) throw new Error('未能提取到网页正文');
    const titleMatch = text.match(/^Title:\s*(.+)$/m);
    const body = text
      .replace(/^Title:.*\n?/m, '')
      .replace(/^URL Source:.*\n?/m, '')
      .replace(/^Markdown Content:\n?/m, '')
      .trim();
    return {
      title: titleMatch?.[1]?.trim(),
      content: body.slice(0, MAX_EXTRACTED_CHARS),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('提取超时，该网站可能需要登录或限制访问，请手动复制正文。');
    }
    throw err instanceof Error ? err : new Error('提取失败，请手动复制网页正文。');
  } finally {
    window.clearTimeout(timer);
  }
}

export function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(dataUrlToBase64(String(reader.result || '')));
    reader.onerror = () => reject(new Error('附件编码失败'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片读取失败，请尝试其他格式'));
    img.src = src;
  });
}
