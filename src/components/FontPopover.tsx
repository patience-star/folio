import { useEffect, useRef } from 'react';
import { Check, Monitor, Moon, Sun, Type } from 'lucide-react';
import type { FontPresetId, FontScale, ThemeMode, TypographySettings } from '../types';
import { FONT_PRESETS, FONT_SCALES, THEME_MODES } from '../lib/typography';

interface FontPopoverProps {
  typography: TypographySettings;
  onChange: (next: TypographySettings) => void;
  onClose: () => void;
}

export function FontPopover({ typography, onChange, onClose }: FontPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [onClose]);

  const setPreset = (fontPreset: FontPresetId) => {
    onChange({ ...typography, fontPreset });
  };

  const setScale = (fontScale: FontScale) => {
    onChange({ ...typography, fontScale });
  };

  const setTheme = (themeMode: ThemeMode) => {
    onChange({ ...typography, themeMode });
  };

  const themeIcon = (id: ThemeMode) => {
    if (id === 'light') return <Sun size={13} />;
    if (id === 'dark') return <Moon size={13} />;
    return <Monitor size={13} />;
  };

  return (
    <div
      ref={ref}
      className="font-popover"
      role="dialog"
      aria-label="外观主题与字体设置"
    >
      {/* Light / Dark / System Theme Switcher */}
      <div className="theme-segmented" role="radiogroup" aria-label="外观主题">
        {THEME_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={typography.themeMode === m.id}
            className={`theme-seg-btn ${typography.themeMode === m.id ? 'active' : ''}`}
            onClick={() => setTheme(m.id)}
          >
            {themeIcon(m.id)}
            <span>{m.label}</span>
          </button>
        ))}
      </div>

      <div className="font-popover-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600 }}>
          <Type size={14} />
          <span>阅读字体与字号</span>
        </span>
        <div className="scale-pills" role="group" aria-label="字号大小">
          {FONT_SCALES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`scale-pill ${typography.fontScale === s.id ? 'active' : ''}`}
              onClick={() => setScale(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="font-preset-list">
        {FONT_PRESETS.map((preset) => {
          const active = typography.fontPreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`font-preset-card ${active ? 'active' : ''}`}
              onClick={() => setPreset(preset.id)}
            >
              <div className="font-preset-top">
                <span
                  className="font-preset-sample"
                  style={{ fontFamily: preset.displayFont, fontWeight: preset.displayWeight }}
                >
                  {preset.sampleTitle}
                </span>
                {active && <Check size={14} strokeWidth={2.5} />}
              </div>
              <div className="font-preset-meta">
                <strong>{preset.name}</strong> · {preset.tagline}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
