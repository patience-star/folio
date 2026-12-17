import { getStroke, type StrokeOptions } from 'perfect-freehand';
import type { InkPoint, InkStroke, InkTool } from '../types';

export interface InkToolbarState {
  tool: InkTool;
  penColor: string;
  highlightColor: string;
  /** Relative size tier: 1 (fine), 2 (medium), 3 (bold) */
  penSizeTier: 1 | 2 | 3;
  highlightSizeTier: 1 | 2 | 3;
  /** Palm rejection: when true, finger touches scroll while stylus writes */
  stylusOnly: boolean;
  /** Straight-line assist for underlines & highlights */
  straightLine: boolean;
}

export const DEFAULT_INK_TOOLBAR: InkToolbarState = {
  tool: 'fountain',
  penColor: '#1e293b',
  highlightColor: '#fde047',
  penSizeTier: 2,
  highlightSizeTier: 2,
  stylusOnly: false,
  straightLine: false,
};

export const PEN_PALETTE = [
  { id: 'ink', label: '深墨黑', value: '#1e293b' },
  { id: 'crimson', label: '批注红', value: '#dc2626' },
  { id: 'cobalt', label: '钢笔蓝', value: '#2563eb' },
  { id: 'forest', label: '松柏绿', value: '#059669' },
  { id: 'amber', label: '焦糖橙', value: '#d97706' },
  { id: 'ivory', label: '象牙白', value: '#f8fafc' },
];

export const HIGHLIGHT_PALETTE = [
  { id: 'sun', label: '暖阳黄', value: '#fde047' },
  { id: 'mint', label: '薄荷绿', value: '#86efac' },
  { id: 'rose', label: '樱花粉', value: '#fda4af' },
  { id: 'sky', label: '晴空蓝', value: '#93c5fd' },
  { id: 'lavender', label: '浅薰紫', value: '#d8b4fe' },
];

const PEN_WIDTHS: Record<1 | 2 | 3, number> = {
  1: 0.0028,
  2: 0.0044,
  3: 0.0068,
};

const HIGHLIGHT_WIDTHS: Record<1 | 2 | 3, number> = {
  1: 0.018,
  2: 0.026,
  3: 0.036,
};

export function getNormalizedWidth(state: InkToolbarState): number {
  if (state.tool === 'highlighter') {
    return HIGHLIGHT_WIDTHS[state.highlightSizeTier];
  }
  return PEN_WIDTHS[state.penSizeTier];
}

function getSvgPathFromStroke(outlinePoints: number[][]): string {
  const len = outlinePoints.length;
  if (!len) return '';

  const d: (string | number)[] = [];
  const p0 = outlinePoints[0];
  const p1 = outlinePoints[1] || p0;
  d.push('M', p0[0].toFixed(2), p0[1].toFixed(2));
  d.push('Q', p0[0].toFixed(2), p0[1].toFixed(2), ((p0[0] + p1[0]) / 2).toFixed(2), ((p0[1] + p1[1]) / 2).toFixed(2));

  for (let i = 1; i < len; i++) {
    const curr = outlinePoints[i];
    const next = outlinePoints[(i + 1) % len];
    d.push(
      'Q',
      curr[0].toFixed(2),
      curr[1].toFixed(2),
      ((curr[0] + next[0]) / 2).toFixed(2),
      ((curr[1] + next[1]) / 2).toFixed(2)
    );
  }
  d.push('Z');
  return d.join(' ');
}

/**
 * Render a single vector InkStroke with natural variable-width calligraphy/gel/highlighter
 * fidelity using perfect-freehand filled outline polygons.
 */
export function renderInkStroke(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  width: number,
  height: number,
  isDarkSurface: boolean
): void {
  if (!stroke.points.length || width <= 0 || height <= 0) return;

  const style = stroke.penStyle || (stroke.tool === 'highlighter' ? 'highlighter' : 'fountain');
  const sizePx = Math.max(1.8, stroke.width * width);

  ctx.save();

  // Straight-line fast path (used by straight highlighter & hold-to-straighten underlines)
  if (stroke.straight && stroke.points.length >= 2) {
    const first = stroke.points[0];
    const last = stroke.points[stroke.points.length - 1];
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = sizePx;
    ctx.lineCap = style === 'highlighter' ? 'butt' : 'round';
    if (style === 'highlighter') {
      ctx.globalAlpha = isDarkSurface ? 0.34 : stroke.opacity;
      ctx.globalCompositeOperation = isDarkSurface ? 'source-over' : 'multiply';
    } else {
      ctx.globalAlpha = stroke.opacity;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.beginPath();
    ctx.moveTo(first.x * width, first.y * height);
    ctx.lineTo(last.x * width, last.y * height);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Convert normalized points to pixel space for perfect-freehand
  const pixelPoints: [number, number, number][] = stroke.points.map((pt) => [
    pt.x * width,
    pt.y * height,
    pt.p,
  ]);

  let options: StrokeOptions;
  if (style === 'highlighter') {
    options = {
      size: sizePx,
      thinning: 0,
      smoothing: 0.55,
      streamline: 0.68,
      simulatePressure: false,
      easing: (t) => t,
      start: { cap: true, taper: 0 },
      end: { cap: true, taper: 0 },
    };
  } else if (style === 'ballpoint') {
    options = {
      size: sizePx * 1.15,
      thinning: 0.24,
      smoothing: 0.62,
      streamline: 0.56,
      simulatePressure: stroke.simulatedPressure ?? true,
      start: { cap: true, taper: Math.min(12, sizePx * 2.2) },
      end: { cap: true, taper: Math.min(14, sizePx * 2.5) },
    };
  } else {
    // Expressive Fountain Pen (Notes+ / GoodNotes silky ink taper)
    options = {
      size: sizePx * 1.38,
      thinning: 0.62,
      smoothing: 0.64,
      streamline: 0.58,
      simulatePressure: stroke.simulatedPressure ?? true,
      easing: (t) => Math.sin((t * Math.PI) / 2),
      start: { cap: true, taper: Math.min(22, sizePx * 4.5) },
      end: { cap: true, taper: Math.min(26, sizePx * 5.2) },
    };
  }

  const outline = getStroke(pixelPoints, options);
  const pathData = getSvgPathFromStroke(outline);
  if (!pathData) {
    ctx.restore();
    return;
  }

  ctx.fillStyle = stroke.color;
  if (style === 'highlighter') {
    ctx.globalAlpha = isDarkSurface ? 0.34 : stroke.opacity;
    ctx.globalCompositeOperation = isDarkSurface ? 'source-over' : 'multiply';
  } else {
    ctx.globalAlpha = stroke.opacity;
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.fill(new Path2D(pathData));
  ctx.restore();
}

/**
 * Segment-accurate distance check for smooth stroke-based erasing
 * (works even across long straight lines with only 2 endpoints).
 */
function distToSegmentSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - x1;
    const ey = py - y1;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

export function isPointHittingStroke(
  pt: InkPoint,
  stroke: InkStroke,
  hitRadius = 0.024
): boolean {
  const pts = stroke.points;
  if (!pts.length) return false;
  const rSq = (hitRadius + stroke.width * 0.5) ** 2;

  if (pts.length === 1) {
    const dx = pt.x - pts[0].x;
    const dy = pt.y - pts[0].y;
    return dx * dx + dy * dy <= rSq;
  }

  if (stroke.straight) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    return distToSegmentSq(pt.x, pt.y, first.x, first.y, last.x, last.y) <= rSq;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (distToSegmentSq(pt.x, pt.y, a.x, a.y, b.x, b.y) <= rSq) {
      return true;
    }
  }
  return false;
}
