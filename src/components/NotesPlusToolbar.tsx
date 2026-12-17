import {
  Eraser,
  Feather,
  Hand,
  Highlighter,
  Maximize2,
  Minimize2,
  Minus,
  PenTool,
  Redo2,
  ShieldCheck,
  Type,
  Undo2,
} from 'lucide-react';
import type { InkTool } from '../types';
import {
  HIGHLIGHT_PALETTE,
  PEN_PALETTE,
  type InkToolbarState,
} from '../lib/ink';

interface NotesPlusToolbarProps {
  state: InkToolbarState;
  onChange: (next: InkToolbarState) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  focusMode?: boolean;
  onToggleFocus?: () => void;
}

const TOOL_ITEMS: { id: InkTool; label: string; title: string; Icon: typeof PenTool }[] = [
  { id: 'hand', label: '浏览', title: '手势滑动浏览（手写笔仍可直接落笔书写）', Icon: Hand },
  { id: 'fountain', label: '钢笔', title: '压感钢笔（自然笔锋与收尖，类笔记+体验）', Icon: Feather },
  { id: 'pen', label: '圆珠笔', title: '顺滑中性笔（均匀流畅，适合密字与公式）', Icon: PenTool },
  { id: 'highlighter', label: '荧光笔', title: '半透明荧光笔（不遮挡原字，停顿可自动拉直）', Icon: Highlighter },
  { id: 'text', label: '文字', title: '在 PDF / 图片任意位置点击添加可拖拽文字/公式批注', Icon: Type },
  { id: 'eraser', label: '橡皮', title: '滑动整笔擦除', Icon: Eraser },
];

/**
 * Floating Notes+ (笔记+) style unified pen dock shared across all pages.
 */
export function NotesPlusToolbar({
  state,
  onChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  focusMode,
  onToggleFocus,
}: NotesPlusToolbarProps) {
  const isHighlighter = state.tool === 'highlighter';
  const showPalette =
    state.tool === 'fountain' ||
    state.tool === 'pen' ||
    state.tool === 'highlighter' ||
    state.tool === 'text';
  const showSizes =
    state.tool === 'fountain' || state.tool === 'pen' || state.tool === 'highlighter';

  const palette = isHighlighter ? HIGHLIGHT_PALETTE : PEN_PALETTE;
  const activeColor = isHighlighter ? state.highlightColor : state.penColor;
  const activeTier = isHighlighter ? state.highlightSizeTier : state.penSizeTier;

  return (
    <div className="np-dock" role="toolbar" aria-label="笔记+ 手写与批注工具栏">
      {/* Tool Switcher */}
      <div className="np-dock-section">
        {TOOL_ITEMS.map(({ id, label, title, Icon }) => (
          <button
            key={id}
            type="button"
            className={`np-tool-btn ${state.tool === id ? 'active' : ''}`}
            onClick={() => onChange({ ...state, tool: id })}
            title={title}
            aria-pressed={state.tool === id}
          >
            <Icon size={15} strokeWidth={2} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {showSizes && (
        <>
          <span className="np-divider" aria-hidden="true" />
          <div className="np-dock-section" role="radiogroup" aria-label="笔触粗细">
            {([1, 2, 3] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                role="radio"
                aria-checked={activeTier === tier}
                aria-label={tier === 1 ? '细' : tier === 2 ? '中' : '粗'}
                title={tier === 1 ? '细笔触' : tier === 2 ? '中等笔触' : '粗笔触'}
                className={`np-size-btn ${activeTier === tier ? 'active' : ''}`}
                onClick={() =>
                  onChange(
                    isHighlighter
                      ? { ...state, highlightSizeTier: tier }
                      : { ...state, penSizeTier: tier }
                  )
                }
              >
                <span
                  className="np-size-dot"
                  style={{
                    width: tier === 1 ? 5 : tier === 2 ? 8 : 11,
                    height: tier === 1 ? 5 : tier === 2 ? 8 : 11,
                  }}
                />
              </button>
            ))}
          </div>
        </>
      )}

      {showPalette && (
        <>
          <span className="np-divider" aria-hidden="true" />
          <div className="np-dock-section np-swatches" role="radiogroup" aria-label="墨水颜色">
            {palette.map((swatch) => (
              <button
                key={swatch.id}
                type="button"
                role="radio"
                aria-checked={activeColor === swatch.value}
                aria-label={swatch.label}
                title={swatch.label}
                className={`ink-swatch ${activeColor === swatch.value ? 'active' : ''}`}
                style={{ background: swatch.value }}
                onClick={() =>
                  onChange(
                    isHighlighter
                      ? { ...state, highlightColor: swatch.value }
                      : { ...state, penColor: swatch.value }
                  )
                }
              />
            ))}
          </div>
        </>
      )}

      <span className="np-divider" aria-hidden="true" />

      {/* Smart Assist + Palm Rejection + Undo/Redo + Focus Mode */}
      <div className="np-dock-section">
        {(state.tool === 'fountain' || state.tool === 'pen' || state.tool === 'highlighter') && (
          <button
            type="button"
            className={`np-chip-btn ${state.straightLine ? 'active' : ''}`}
            onClick={() => onChange({ ...state, straightLine: !state.straightLine })}
            title="开启后直接画笔直下划线/荧光条（未开启时画完停顿 0.4 秒也会自动拉直）"
          >
            <Minus size={13} />
            <span>直线</span>
          </button>
        )}

        <button
          type="button"
          className={`np-chip-btn ${state.stylusOnly ? 'active' : ''}`}
          onClick={() => onChange({ ...state, stylusOnly: !state.stylusOnly })}
          title="平板防误触：仅 Apple Pencil / 手写笔可书写，手指可直接滚动缩放"
        >
          <ShieldCheck size={13} />
          <span>防误触</span>
        </button>

        <button
          type="button"
          className="ink-icon-btn"
          disabled={!canUndo}
          onClick={onUndo}
          title="撤销 (Undo)"
          aria-label="撤销"
        >
          <Undo2 size={15} />
        </button>
        <button
          type="button"
          className="ink-icon-btn"
          disabled={!canRedo}
          onClick={onRedo}
          title="重做 (Redo)"
          aria-label="重做"
        >
          <Redo2 size={15} />
        </button>

        {onToggleFocus && (
          <button
            type="button"
            className={`np-chip-btn ${focusMode ? 'active' : ''}`}
            onClick={onToggleFocus}
            title={focusMode ? '退出专注全屏' : '专注全屏（隐藏侧栏，整块平板屏幕做笔记）'}
          >
            {focusMode ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{focusMode ? '退出全屏' : '全屏'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
