import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { InkStroke } from '../types';
import { formatFileSize } from '../lib/media';
import { AnnotatableSurface } from './AnnotatableSurface';

interface PdfAnnotatorProps {
  blob: Blob;
  fileName: string;
  sizeBytes: number;
  downloadUrl: string;
  annotationsByKey: Record<string, InkStroke[]>;
  onSaveStrokes: (targetKey: string, nextStrokes: InkStroke[]) => void | Promise<void>;
}

interface PdfDocLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<{
    getViewport: (opts: { scale: number }) => { width: number; height: number };
    render: (opts: {
      canvasContext: CanvasRenderingContext2D;
      viewport: { width: number; height: number };
      canvas: HTMLCanvasElement;
    }) => { promise: Promise<void>; cancel: () => void };
  }>;
  destroy: () => Promise<void>;
}

/**
 * In-app high-DPI PDF page viewer with per-page Apple Pencil / stylus ink annotation layer.
 */
export function PdfAnnotator({
  blob,
  fileName,
  sizeBytes,
  downloadUrl,
  annotationsByKey,
  onSaveStrokes,
}: PdfAnnotatorProps) {
  const [pdfDoc, setPdfDoc] = useState<PdfDocLike | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [renderingPage, setRenderingPage] = useState(false);
  const [error, setError] = useState('');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Load PDF document from IndexedDB Blob via pdfjs-dist
  useEffect(() => {
    let active = true;
    let loadingTaskRef: { destroy?: () => Promise<void> } | null = null;
    let loadedDoc: (PdfDocLike & { destroy?: () => Promise<void> }) | null = null;

    (async () => {
      try {
        const buffer = await blob.arrayBuffer();
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();

        const task = pdfjsLib.getDocument({ data: buffer.slice(0) });
        loadingTaskRef = task as unknown as { destroy?: () => Promise<void> };
        const doc = (await task.promise) as unknown as PdfDocLike & { destroy?: () => Promise<void> };
        if (!active) {
          if (typeof doc.destroy === 'function') void doc.destroy();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
        setError('');
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'PDF 预览加载失败，可点击右侧下载原件查看。');
        }
      } finally {
        if (active) setLoadingDoc(false);
      }
    })();

    return () => {
      active = false;
      try {
        if (loadedDoc && typeof loadedDoc.destroy === 'function') {
          void loadedDoc.destroy();
        } else if (loadingTaskRef && typeof loadingTaskRef.destroy === 'function') {
          void loadingTaskRef.destroy();
        }
      } catch {
        // ignore cleanup errors on rapid unmount
      }
    };
  }, [blob]);

  // Render active page at crisp Retina DPI
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    let activeRenderTask: { promise: Promise<void>; cancel: () => void } | null = null;

    Promise.resolve().then(async () => {
      if (cancelled || !canvasRef.current) return;
      setRenderingPage(true);
      try {
        const page = await pdfDoc.getPage(currentPage);
        if (cancelled || !canvasRef.current) return;

        const containerWidth = Math.max(280, (containerRef.current?.clientWidth || 720) - 2);
        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = Math.min(2.2, containerWidth / baseViewport.width);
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

        activeRenderTask = page.render({
          canvasContext: ctx,
          viewport: renderViewport,
          canvas,
        });
        await activeRenderTask.promise;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (!cancelled && !msg.toLowerCase().includes('cancel')) {
          setError('渲染当前 PDF 页面失败，请切换页码重试。');
        }
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    });

    return () => {
      cancelled = true;
      if (activeRenderTask) {
        try {
          activeRenderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, currentPage, zoom]);

  const targetKey = `pdf:page-${currentPage}`;
  const currentStrokes = annotationsByKey[targetKey] || [];

  // Count how many pages have annotations
  const annotatedPageCount = Object.keys(annotationsByKey).filter(
    (k) => k.startsWith('pdf:page-') && (annotationsByKey[k]?.length || 0) > 0
  ).length;

  return (
    <section className="pdf-reader-shell" aria-label={`PDF 预览与圈画：${fileName}`}>
      {/* Top PDF Control Header */}
      <div className="pdf-reader-bar">
        <div className="attachment-file-meta">
          <FileText size={15} />
          <span className="attachment-file-name" title={fileName}>
            {fileName}
          </span>
          <span className="attachment-file-size">{formatFileSize(sizeBytes)}</span>
          {annotatedPageCount > 0 && (
            <span className="ink-count-badge">已批注 {annotatedPageCount} 页</span>
          )}
        </div>

        <div className="pdf-controls">
          {numPages > 0 && (
            <div className="pdf-pager">
              <button
                type="button"
                className="ink-icon-btn"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                aria-label="上一页"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="pdf-page-indicator">
                {currentPage} / {numPages}
              </span>
              <button
                type="button"
                className="ink-icon-btn"
                disabled={currentPage >= numPages}
                onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
                aria-label="下一页"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}

          <div className="pdf-zoom-group">
            <button
              type="button"
              className="ink-icon-btn"
              disabled={zoom <= 0.75}
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
              aria-label="缩小"
              title="缩小"
            >
              <ZoomOut size={14} />
            </button>
            <span className="pdf-zoom-label">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="ink-icon-btn"
              disabled={zoom >= 2}
              onClick={() => setZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
              aria-label="放大"
              title="放大"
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

      {error && <div className="notice-banner error">{error}</div>}

      {/* Page Canvas + Stylus Ink Layer */}
      <div className="pdf-viewport-scroll" ref={containerRef}>
        {loadingDoc ? (
          <div className="pdf-loading-box">
            <Loader2 size={20} className="spin" />
            <span>正在渲染 PDF 页面…</span>
          </div>
        ) : (
          <AnnotatableSurface
            targetKey={targetKey}
            strokes={currentStrokes}
            onSaveStrokes={onSaveStrokes}
            label={`PDF 第 ${currentPage} 页`}
          >
            <div className="pdf-canvas-wrap">
              <canvas ref={canvasRef} className="pdf-page-canvas" />
              {renderingPage && (
                <div className="pdf-page-spinner">
                  <Loader2 size={16} className="spin" />
                </div>
              )}
            </div>
          </AnnotatableSurface>
        )}
      </div>
    </section>
  );
}
