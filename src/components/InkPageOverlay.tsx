import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GripHorizontal, Trash2 } from 'lucide-react';
import type { InkPoint, InkStroke, TextNoteBox } from '../types';
import {
  getNormalizedWidth,
  isPointHittingStroke,
  renderInkStroke,
  type InkToolbarState,
} from '../lib/ink';
import { InlineRichText } from './MarkdownView';
import { uid } from '../lib/db';

interface InkPageOverlayProps {
  targetKey: string;
  strokes: InkStroke[];
  textBoxes: TextNoteBox[];
  toolbar: InkToolbarState;
  /** True when the underlying paper itself is light (e.g., PDF / blank note page) so highlighter uses multiply */
  lightPaper?: boolean;
  onCommitLayer: (
    targetKey: string,
    nextStrokes: InkStroke[],
    nextTextBoxes: TextNoteBox[]
  ) => void;
  children: React.ReactNode;
}

/**
 * Dual-layer zero-latency handwriting & text-box annotation surface.
 * - Static canvas: renders committed vector strokes only when layer changes or resizes
 * - Live canvas: draws active stroke imperatively on 120Hz getCoalescedEvents() with ZERO React re-renders during writing
 * - Supports Apple Pencil / stylus hardware pressure, palm rejection, hold-to-straighten, and on-page LaTeX text boxes
 */
export function InkPageOverlay({
  targetKey,
  strokes,
  textBoxes,
  toolbar,
  lightPaper = true,
  onCommitLayer,
  children,
}: InkPageOverlayProps) {
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [editingBoxId, setEditingBoxId] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);

  const strokesRef = useRef<InkStroke[]>(strokes);
  const textBoxesRef = useRef<TextNoteBox[]>(textBoxes);
  const toolbarRef = useRef<InkToolbarState>(toolbar);
  const sizeRef = useRef(size);

  const activePointerIdRef = useRef<number | null>(null);
  const activeStrokeRef = useRef<InkStroke | null>(null);
  const eraserPosRef = useRef<InkPoint | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const erasedDuringDragRef = useRef(false);

  const draggingBoxRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  useEffect(() => {
    textBoxesRef.current = textBoxes;
  }, [textBoxes]);

  useEffect(() => {
    toolbarRef.current = toolbar;
  }, [toolbar]);

  useEffect(() => {
    sizeRef.current = size;
  }, [size]);

  const isDarkSurface = useCallback(() => {
    if (lightPaper) return false;
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }, [lightPaper]);

  // Observe underlying PDF / image dimensions cleanly
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w > 0 && h > 0) {
        setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Sync backing store resolution & redraw committed static strokes
  useEffect(() => {
    const staticCanvas = staticCanvasRef.current;
    const liveCanvas = liveCanvasRef.current;
    if (!staticCanvas || !liveCanvas || size.w === 0 || size.h === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const pw = Math.round(size.w * dpr);
    const ph = Math.round(size.h * dpr);

    if (staticCanvas.width !== pw || staticCanvas.height !== ph) {
      staticCanvas.width = pw;
      staticCanvas.height = ph;
    }
    if (liveCanvas.width !== pw || liveCanvas.height !== ph) {
      liveCanvas.width = pw;
      liveCanvas.height = ph;
    }

    const ctx = staticCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    const dark = isDarkSurface();
    for (const st of strokes) {
      renderInkStroke(ctx, st, size.w, size.h, dark);
    }
  }, [strokes, size, isDarkSurface]);

  // Imperative live stroke & eraser-ring painter (zero React re-renders during writing!)
  const paintLiveStrokeNow = useCallback(() => {
    rafIdRef.current = null;
    const liveCanvas = liveCanvasRef.current;
    if (!liveCanvas) return;
    const { w, h } = sizeRef.current;
    if (w === 0 || h === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const ctx = liveCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const st = activeStrokeRef.current;
    if (st) {
      renderInkStroke(ctx, st, w, h, isDarkSurface());
    }

    const er = eraserPosRef.current;
    if (er) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(er.x * w, er.y * h, Math.max(12, w * 0.02), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }, [isDarkSurface]);

  const scheduleLivePaint = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(paintLiveStrokeNow);
  }, [paintLiveStrokeNow]);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearHoldTimer();
      if (rafIdRef.current !== null) window.cancelAnimationFrame(rafIdRef.current);
    };
  }, []);

  const toNormalized = (clientX: number, clientY: number, pressure: number, isPen: boolean, rect: DOMRect): InkPoint => {
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / (rect.width || 1)));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / (rect.height || 1)));
    const p = isPen && pressure > 0 ? Math.min(1, Math.max(0.08, pressure)) : 0.5;
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)), p: Number(p.toFixed(3)) };
  };

  const repaintStaticFromRef = useCallback(() => {
    const staticCanvas = staticCanvasRef.current;
    const { w, h } = sizeRef.current;
    if (!staticCanvas || w === 0 || h === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const ctx = staticCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const dark = isDarkSurface();
    for (const st of strokesRef.current) {
      renderInkStroke(ctx, st, w, h, dark);
    }
  }, [isDarkSurface]);

  const eraseAt = useCallback(
    (pt: InkPoint) => {
      const prev = strokesRef.current;
      const next = prev.filter((st) => !isPointHittingStroke(pt, st));
      if (next.length !== prev.length) {
        strokesRef.current = next;
        erasedDuringDragRef.current = true;
        repaintStaticFromRef();
      }
    },
    [repaintStaticFromRef]
  );

  const armHoldToStraighten = useCallback(() => {
    clearHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      const st = activeStrokeRef.current;
      if (!st || st.straight || st.points.length < 5) return;
      const first = st.points[0];
      const last = st.points[st.points.length - 1];
      const dist = Math.hypot(last.x - first.x, last.y - first.y);
      if (dist >= 0.055) {
        activeStrokeRef.current = {
          ...st,
          straight: true,
          points: [first, last],
        };
        scheduleLivePaint();
      }
    }, 380);
  }, [scheduleLivePaint]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tb = toolbarRef.current;
    const isPen = e.pointerType === 'pen';
    const isTouch = e.pointerType === 'touch';

    // Palm rejection: fingers scroll freely when stylusOnly is on
    if (tb.stylusOnly && isTouch) return;

    // Text tool: tap anywhere to drop a crisp note box directly on the PDF / image
    if (tb.tool === 'text' && !isPen) {
      if (e.button !== 0 && !isTouch) return;
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const pt = toNormalized(e.clientX, e.clientY, 0.5, false, rect);
      const newBox: TextNoteBox = {
        id: uid('txt'),
        x: Math.min(0.84, Math.max(0.03, pt.x)),
        y: Math.min(0.92, Math.max(0.03, pt.y)),
        text: '',
        color: tb.penColor === '#f8fafc' ? '#1e293b' : tb.penColor,
        fontSize: 15,
      };
      const nextBoxes = [...textBoxesRef.current, newBox];
      textBoxesRef.current = nextBoxes;
      onCommitLayer(targetKey, strokesRef.current, nextBoxes);
      setEditingBoxId(newBox.id);
      return;
    }

    // Hand tool lets fingers/mouse scroll; real Apple Pencil still writes instantly!
    const effectiveTool =
      tb.tool === 'hand' || (tb.tool === 'text' && isPen)
        ? isPen
          ? 'fountain'
          : 'hand'
        : tb.tool;

    if (effectiveTool === 'hand') return;
    if (e.button !== 0 && !isPen && !isTouch) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerIdRef.current = e.pointerId;
    setEditingBoxId(null);

    const rect = e.currentTarget.getBoundingClientRect();
    const pt = toNormalized(e.clientX, e.clientY, e.pressure, isPen, rect);

    if (effectiveTool === 'eraser') {
      erasedDuringDragRef.current = false;
      eraserPosRef.current = pt;
      scheduleLivePaint();
      eraseAt(pt);
      return;
    }

    const isHighlighter = effectiveTool === 'highlighter';
    const penStyle =
      effectiveTool === 'highlighter'
        ? 'highlighter'
        : effectiveTool === 'pen'
          ? 'ballpoint'
          : 'fountain';

    const stroke: InkStroke = {
      id: uid('ink'),
      tool: isHighlighter ? 'highlighter' : 'pen',
      penStyle,
      color: isHighlighter ? tb.highlightColor : tb.penColor,
      width: getNormalizedWidth({ ...tb, tool: effectiveTool }),
      opacity: isHighlighter ? 0.42 : 0.96,
      simulatedPressure: !isPen,
      straight: tb.straightLine,
      points: [pt],
    };

    activeStrokeRef.current = stroke;
    scheduleLivePaint();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();

    const rect = e.currentTarget.getBoundingClientRect();
    const isPen = e.pointerType === 'pen';

    // Capture full 120Hz/240Hz coalesced hardware stylus samples (Apple Pencil Pro / Android Stylus)
    const nativeEvt = e.nativeEvent as PointerEvent;
    const rawEvents: PointerEvent[] =
      typeof nativeEvt.getCoalescedEvents === 'function'
        ? nativeEvt.getCoalescedEvents()
        : [nativeEvt];
    const samples = rawEvents.length > 0 ? rawEvents : [nativeEvt];

    if (!activeStrokeRef.current) {
      // Eraser drag
      for (const sample of samples) {
        const pt = toNormalized(sample.clientX, sample.clientY, sample.pressure, isPen, rect);
        eraserPosRef.current = pt;
        eraseAt(pt);
      }
      scheduleLivePaint();
      return;
    }

    const st = activeStrokeRef.current;
    let moved = false;

    for (const sample of samples) {
      const pt = toNormalized(sample.clientX, sample.clientY, sample.pressure, isPen, rect);
      if (st.straight) {
        if (st.points.length === 1) {
          st.points.push(pt);
        } else {
          st.points[1] = pt;
        }
        moved = true;
      } else {
        const last = st.points[st.points.length - 1];
        const dx = pt.x - last.x;
        const dy = pt.y - last.y;
        // 0.0012 normalized min distance (~1px on 800px canvas) preserves curves cleanly without micro-jitter
        if (dx * dx + dy * dy >= 0.0000014) {
          st.points.push(pt);
          moved = true;
        }
      }
    }

    if (moved) {
      scheduleLivePaint();
      if (!st.straight) {
        armHoldToStraighten();
      }
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    eraserPosRef.current = null;
    clearHoldTimer();

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;

    // Clear live overlay immediately
    const liveCanvas = liveCanvasRef.current;
    if (liveCanvas) {
      const ctx = liveCanvas.getContext('2d');
      ctx?.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
    }

    if (finished && finished.points.length > 0) {
      const nextStrokes = [...strokesRef.current, finished];
      strokesRef.current = nextStrokes;
      onCommitLayer(targetKey, nextStrokes, textBoxesRef.current);
    } else if (erasedDuringDragRef.current) {
      erasedDuringDragRef.current = false;
      onCommitLayer(targetKey, strokesRef.current, textBoxesRef.current);
    }
  };

  // Text note box interactions (edit, drag, delete)
  const updateTextBox = (id: string, text: string) => {
    const nextBoxes = textBoxesRef.current.map((b) => (b.id === id ? { ...b, text } : b));
    textBoxesRef.current = nextBoxes;
    onCommitLayer(targetKey, strokesRef.current, nextBoxes);
  };

  const removeTextBox = (id: string) => {
    const nextBoxes = textBoxesRef.current.filter((b) => b.id !== id);
    textBoxesRef.current = nextBoxes;
    if (editingBoxId === id) setEditingBoxId(null);
    onCommitLayer(targetKey, strokesRef.current, nextBoxes);
  };

  const handleBoxDragStart = (e: React.PointerEvent, box: TextNoteBox) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    draggingBoxRef.current = {
      id: box.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: box.x,
      origY: box.y,
    };
  };

  const handleBoxDragMove = (e: React.PointerEvent) => {
    const drag = draggingBoxRef.current;
    if (!drag || !stageRef.current) return;
    e.stopPropagation();
    const rect = stageRef.current.getBoundingClientRect();
    const dx = (e.clientX - drag.startClientX) / (rect.width || 1);
    const dy = (e.clientY - drag.startClientY) / (rect.height || 1);
    const nx = Math.min(0.9, Math.max(0.02, Number((drag.origX + dx).toFixed(4))));
    const ny = Math.min(0.94, Math.max(0.02, Number((drag.origY + dy).toFixed(4))));
    const nextBoxes = textBoxesRef.current.map((b) =>
      b.id === drag.id ? { ...b, x: nx, y: ny } : b
    );
    textBoxesRef.current = nextBoxes;
    onCommitLayer(targetKey, strokesRef.current, nextBoxes);
  };

  const handleBoxDragEnd = () => {
    draggingBoxRef.current = null;
  };

  const isWritingMode = toolbar.tool !== 'hand' && toolbar.tool !== 'text';
  const touchActionValue =
    isWritingMode && !toolbar.stylusOnly ? 'none' : 'pan-y pinch-zoom';

  const cursorClass =
    toolbar.tool === 'hand'
      ? 'is-passive'
      : toolbar.tool === 'text'
        ? 'is-text-cursor'
        : toolbar.tool === 'eraser'
          ? 'is-erasing'
          : 'is-pen-ready';

  return (
    <div className="ink-stage" ref={stageRef}>
      {children}

      {/* Layer 1: Committed static strokes */}
      <canvas
        ref={staticCanvasRef}
        className="ink-overlay-canvas is-static-layer"
        aria-hidden="true"
      />

      {/* Layer 2: Zero-latency live writing & input capture layer */}
      <canvas
        ref={liveCanvasRef}
        className={`ink-overlay-canvas ${cursorClass}`}
        style={{ touchAction: touchActionValue }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
      />

      {/* Layer 3: On-page floating Text / LaTeX Note Boxes */}
      {textBoxes.map((box) => {
        const isEditing = editingBoxId === box.id;
        return (
          <div
            key={box.id}
            className={`pdf-text-note ${isEditing ? 'is-editing' : ''}`}
            style={{
              left: `${box.x * 100}%`,
              top: `${box.y * 100}%`,
              color: box.color,
              fontSize: `${box.fontSize}px`,
            }}
            onClick={(e) => {
              e.stopPropagation();
              setEditingBoxId(box.id);
            }}
          >
            <div className="pdf-text-note-bar">
              <span
                className="pdf-text-drag-handle"
                title="拖动批注位置"
                onPointerDown={(e) => handleBoxDragStart(e, box)}
                onPointerMove={handleBoxDragMove}
                onPointerUp={handleBoxDragEnd}
              >
                <GripHorizontal size={12} />
              </span>
              <button
                type="button"
                className="pdf-text-del-btn"
                title="删除文字批注"
                aria-label="删除文字批注"
                onClick={(e) => {
                  e.stopPropagation();
                  removeTextBox(box.id);
                }}
              >
                <Trash2 size={11} />
              </button>
            </div>

            {isEditing ? (
              <textarea
                className="pdf-text-input"
                autoFocus
                rows={2}
                placeholder="输入批注（支持 $公式$）…"
                value={box.text}
                style={{ color: box.color }}
                onChange={(e) => updateTextBox(box.id, e.target.value)}
                onBlur={() => {
                  if (!box.text.trim()) {
                    removeTextBox(box.id);
                  } else {
                    setEditingBoxId(null);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingBoxId(null);
                }}
              />
            ) : (
              <div className="pdf-text-display">
                {box.text ? <InlineRichText text={box.text} /> : <span className="pdf-text-placeholder">双击输入批注…</span>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
