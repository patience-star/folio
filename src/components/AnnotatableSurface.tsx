import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eraser,
  Hand,
  Highlighter,
  PenTool,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { InkPoint, InkStroke, InkTool } from '../types';
import { uid } from '../lib/db';

interface AnnotatableSurfaceProps {
  targetKey: string;
  strokes: InkStroke[];
  onSaveStrokes: (targetKey: string, nextStrokes: InkStroke[]) => void | Promise<void>;
  label?: string;
  defaultDrawing?: boolean;
  children: React.ReactNode;
}

const HIGHLIGHT_COLORS = [
  { id: 'yellow', label: '暖黄荧光', value: '#facc15' },
  { id: 'green', label: '薄荷荧光', value: '#4ade80' },
  { id: 'pink', label: '樱粉荧光', value: '#fb7185' },
  { id: 'blue', label: '晴空荧光', value: '#60a5fa' },
];

const PEN_COLORS = [
  { id: 'red', label: '批注朱红', value: '#dc2626' },
  { id: 'blue', label: '墨蓝', value: '#2563eb' },
  { id: 'ink', label: '炭黑', value: '#18181b' },
  { id: 'ivory', label: '象牙白', value: '#f4f4f5' },
];

function drawStrokeOnContext(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  width: number,
  height: number,
  isDark: boolean
) {
  if (!stroke.points.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke.color;

  if (stroke.tool === 'highlighter') {
    ctx.globalAlpha = isDark ? 0.36 : stroke.opacity;
    ctx.globalCompositeOperation = isDark ? 'source-over' : 'multiply';
  } else {
    ctx.globalAlpha = stroke.opacity;
    ctx.globalCompositeOperation = 'source-over';
  }

  const basePx = Math.max(1.6, stroke.width * width);

  if (stroke.points.length === 1) {
    const pt = stroke.points[0];
    ctx.fillStyle = stroke.color;
    ctx.beginPath();
    ctx.arc(pt.x * width, pt.y * height, basePx / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Smooth quadratic interpolation with gentle stylus pressure modulation
  const avgPressure =
    stroke.points.reduce((acc, pt) => acc + (pt.p || 0.5), 0) / stroke.points.length;
  const pressureScale = stroke.tool === 'pen' ? 0.72 + avgPressure * 0.56 : 1;
  ctx.lineWidth = Math.max(1.5, basePx * pressureScale);

  ctx.beginPath();
  const first = stroke.points[0];
  ctx.moveTo(first.x * width, first.y * height);

  for (let i = 1; i < stroke.points.length - 1; i++) {
    const curr = stroke.points[i];
    const next = stroke.points[i + 1];
    const midX = ((curr.x + next.x) / 2) * width;
    const midY = ((curr.y + next.y) / 2) * height;
    ctx.quadraticCurveTo(curr.x * width, curr.y * height, midX, midY);
  }

  const last = stroke.points[stroke.points.length - 1];
  ctx.lineTo(last.x * width, last.y * height);
  ctx.stroke();
  ctx.restore();
}

function pointNearStroke(pt: InkPoint, stroke: InkStroke, threshold = 0.028): boolean {
  const threshSq = threshold * threshold;
  for (const sp of stroke.points) {
    const dx = pt.x - sp.x;
    const dy = pt.y - sp.y;
    if (dx * dx + dy * dy <= threshSq) return true;
  }
  return false;
}

/**
 * Interactive Apple Pencil / Tablet Stylus / Touch / Mouse ink annotation overlay.
 * Stores normalized [0..1] vector strokes so markings stay aligned across zoom levels and devices.
 */
export function AnnotatableSurface({
  targetKey,
  strokes,
  onSaveStrokes,
  label,
  defaultDrawing = false,
  children,
}: AnnotatableSurfaceProps) {
  const [drawingMode, setDrawingMode] = useState(defaultDrawing);
  const [stylusOnly, setStylusOnly] = useState(false);
  const [tool, setTool] = useState<InkTool>('highlighter');
  const [highlightColor, setHighlightColor] = useState(HIGHLIGHT_COLORS[0].value);
  const [penColor, setPenColor] = useState(PEN_COLORS[0].value);
  const [activeStroke, setActiveStroke] = useState<InkStroke | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const currentStrokeRef = useRef<InkStroke | null>(null);
  const strokesRef = useRef<InkStroke[]>(strokes);

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  // Keep ink canvas tightly matched to underlying PDF page / image dimensions
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const updateSize = () => {
      const rect = stage.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  // Re-render vector ink strokes whenever strokes, live stroke, or canvas size changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvasSize.w === 0 || canvasSize.h === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(canvasSize.w * dpr);
    canvas.height = Math.round(canvasSize.h * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasSize.w, canvasSize.h);

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    for (const st of strokes) {
      drawStrokeOnContext(ctx, st, canvasSize.w, canvasSize.h, isDark);
    }
    if (activeStroke) {
      drawStrokeOnContext(ctx, activeStroke, canvasSize.w, canvasSize.h, isDark);
    }
  }, [strokes, activeStroke, canvasSize]);

  const toNormalizedPoint = useCallback((e: React.PointerEvent<HTMLCanvasElement>): InkPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / (rect.width || 1)));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / (rect.height || 1)));
    const p = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)), p: Number(p.toFixed(3)) };
  }, []);

  const eraseAtPoint = useCallback(
    (pt: InkPoint) => {
      const current = strokesRef.current;
      const filtered = current.filter((st) => !pointNearStroke(pt, st));
      if (filtered.length !== current.length) {
        strokesRef.current = filtered;
        void onSaveStrokes(targetKey, filtered);
      }
    },
    [onSaveStrokes, targetKey]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const isPen = e.pointerType === 'pen';
    // Palm rejection: if stylusOnly is enabled, ignore bare finger touch so tablet users can scroll freely
    if (stylusOnly && e.pointerType === 'touch') return;
    // Allow instant Apple Pencil / stylus drawing even when user hasn't clicked "圈画"
    if (!drawingMode && !isPen) return;
    if (e.button !== 0 && !isPen && e.pointerType !== 'touch') return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerIdRef.current = e.pointerId;

    if (!drawingMode && isPen) {
      setDrawingMode(true);
    }

    const pt = toNormalizedPoint(e);

    if (tool === 'eraser') {
      eraseAtPoint(pt);
      return;
    }

    const stroke: InkStroke = {
      id: uid('ink'),
      tool: tool === 'highlighter' ? 'highlighter' : 'pen',
      color: tool === 'highlighter' ? highlightColor : penColor,
      width: tool === 'highlighter' ? 0.026 : 0.0046,
      opacity: tool === 'highlighter' ? 0.45 : 0.94,
      points: [pt],
    };
    currentStrokeRef.current = stroke;
    setActiveStroke(stroke);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();

    const pt = toNormalizedPoint(e);

    if (tool === 'eraser') {
      eraseAtPoint(pt);
      return;
    }

    const st = currentStrokeRef.current;
    if (!st) return;

    const prev = st.points[st.points.length - 1];
    const dx = pt.x - prev.x;
    const dy = pt.y - prev.y;
    // Skip ultra-tiny jitter points to keep saved vector JSON compact
    if (dx * dx + dy * dy < 0.000004) return;

    const nextStroke: InkStroke = {
      ...st,
      points: [...st.points, pt],
    };
    currentStrokeRef.current = nextStroke;
    setActiveStroke(nextStroke);
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const finished = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setActiveStroke(null);

    if (finished && finished.points.length > 0) {
      const nextList = [...strokesRef.current, finished];
      strokesRef.current = nextList;
      void onSaveStrokes(targetKey, nextList);
    }
  };

  const handleUndo = () => {
    if (!strokes.length) return;
    const nextList = strokes.slice(0, -1);
    strokesRef.current = nextList;
    void onSaveStrokes(targetKey, nextList);
  };

  const handleClear = () => {
    if (!strokes.length) return;
    strokesRef.current = [];
    void onSaveStrokes(targetKey, []);
  };

  const palette = tool === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS;
  const activeColor = tool === 'highlighter' ? highlightColor : penColor;

  return (
    <div className={`annotatable-card ${drawingMode ? 'is-drawing' : ''}`}>
      {/* Minimalist PencilKit-style Ink Toolbar */}
      <div className="ink-toolbar" role="toolbar" aria-label="平板笔圈画工具栏">
        <div className="ink-toolbar-group">
          {label && <span className="ink-surface-label">{label}</span>}
          <button
            type="button"
            className={`ink-mode-btn ${drawingMode ? 'active' : ''}`}
            onClick={() => setDrawingMode((v) => !v)}
            title={drawingMode ? '点击切回手指滚动浏览' : '开启荧光笔与手写笔圈画重点'}
          >
            {drawingMode ? <PenTool size={13} /> : <Hand size={13} />}
            <span>{drawingMode ? '圈画中' : '圈画重点'}</span>
          </button>
          {strokes.length > 0 && (
            <span className="ink-count-badge" title={`已有 ${strokes.length} 笔圈画`}>
              {strokes.length} 笔
            </span>
          )}
        </div>

        {drawingMode && (
          <div className="ink-toolbar-group is-tools">
            <button
              type="button"
              className={`ink-tool-btn ${tool === 'highlighter' ? 'active' : ''}`}
              onClick={() => setTool('highlighter')}
              title="荧光笔（不遮挡原字）"
            >
              <Highlighter size={14} />
              <span>荧光</span>
            </button>
            <button
              type="button"
              className={`ink-tool-btn ${tool === 'pen' ? 'active' : ''}`}
              onClick={() => setTool('pen')}
              title="手写批注笔（支持压感）"
            >
              <PenTool size={14} />
              <span>细笔</span>
            </button>
            <button
              type="button"
              className={`ink-tool-btn ${tool === 'eraser' ? 'active' : ''}`}
              onClick={() => setTool('eraser')}
              title="笔画橡皮擦"
            >
              <Eraser size={14} />
              <span>橡皮</span>
            </button>

            {tool !== 'eraser' && (
              <div className="ink-color-row" role="radiogroup" aria-label="笔迹颜色">
                {palette.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={activeColor === c.value}
                    aria-label={c.label}
                    title={c.label}
                    className={`ink-swatch ${activeColor === c.value ? 'active' : ''}`}
                    style={{ background: c.value }}
                    onClick={() =>
                      tool === 'highlighter'
                        ? setHighlightColor(c.value)
                        : setPenColor(c.value)
                    }
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              className={`ink-tool-btn ${stylusOnly ? 'active' : ''}`}
              onClick={() => setStylusOnly((v) => !v)}
              title="开启后仅 Apple Pencil / 平板手写笔可书写，手指可直接滚动页面防误触"
            >
              <ShieldCheck size={13} />
              <span>防误触</span>
            </button>

            <button
              type="button"
              className="ink-icon-btn"
              disabled={strokes.length === 0}
              onClick={handleUndo}
              title="撤销上一笔"
              aria-label="撤销上一笔"
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              className="ink-icon-btn danger"
              disabled={strokes.length === 0}
              onClick={handleClear}
              title="清空本页圈画"
              aria-label="清空本页圈画"
            >
              <Trash2 size={13} />
            </button>
          </div>
        )}
      </div>

      {/* Media Stage + Transparent Vector Ink Overlay */}
      <div className="ink-stage" ref={stageRef}>
        {children}
        <canvas
          ref={canvasRef}
          className={`ink-overlay-canvas ${
            drawingMode ? (tool === 'eraser' ? 'is-erasing' : 'is-pen-ready') : 'is-passive'
          }`}
          style={{
            touchAction: drawingMode && !stylusOnly ? 'none' : 'pan-y pinch-zoom',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
      </div>
    </div>
  );
}
