import type { FontPresetId, FontScale, ThemeMode, TypographySettings } from '../types';

export interface FontPresetMeta {
  id: FontPresetId;
  name: string;
  tagline: string;
  sampleTitle: string;
  displayFont: string;
  readingFont: string;
  displayWeight: number;
}

export const FONT_PRESETS: FontPresetMeta[] = [
  {
    id: 'wenkai',
    name: '霞鹜文楷',
    tagline: '温润书卷楷韵 · 开源阅读人气首选',
    sampleTitle: '折页书房 Folio',
    displayFont: '"Newsreader", "LXGW WenKai TC", "Kaiti SC", "STKaiti", Georgia, serif',
    readingFont: '"Newsreader", "LXGW WenKai TC", "Kaiti SC", "STKaiti", Georgia, serif',
    displayWeight: 700,
  },
  {
    id: 'serif',
    name: '学术思源宋',
    tagline: '经典 LaTeX 论文专著气质 · 配公式绝佳',
    sampleTitle: '精装学术 Folio',
    displayFont: '"Newsreader", "Noto Serif SC", "Songti SC", "STSong", Georgia, serif',
    readingFont: '"Newsreader", "Noto Serif SC", "Songti SC", "STSong", Georgia, serif',
    displayWeight: 700,
  },
  {
    id: 'xiaowei',
    name: '小薇刊物',
    tagline: '优雅杂志大标题笔锋 · 极具设计感',
    sampleTitle: '杂志美学 Folio',
    displayFont: '"Cormorant Garamond", "ZCOOL XiaoWei", "Noto Serif SC", Georgia, serif',
    readingFont: '"Newsreader", "Noto Serif SC", "Songti SC", Georgia, serif',
    displayWeight: 600,
  },
  {
    id: 'sans',
    name: '现代极简黑',
    tagline: '苹果原生干练清爽 · 高效扫读',
    sampleTitle: '极简效率 Folio',
    displayFont: '"Plus Jakarta Sans", "Noto Sans SC", -apple-system, "PingFang SC", sans-serif',
    readingFont: '"Plus Jakarta Sans", "Noto Sans SC", -apple-system, "PingFang SC", sans-serif',
    displayWeight: 700,
  },
];

export const FONT_SCALES: Array<{ id: FontScale; label: string; sizePx: string }> = [
  { id: 'normal', label: '标准', sizePx: '16.5px' },
  { id: 'large', label: '舒适', sizePx: '18px' },
  { id: 'xlarge', label: '大字', sizePx: '19.5px' },
];

export const THEME_MODES: Array<{ id: ThemeMode; label: string }> = [
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
  { id: 'system', label: '跟随系统' },
];

const TYPOGRAPHY_KEY = 'folio.typography.v1';

export const DEFAULT_TYPOGRAPHY: TypographySettings = {
  fontPreset: 'wenkai',
  fontScale: 'normal',
  themeMode: 'system',
};

export function loadTypographySettings(): TypographySettings {
  try {
    const raw = localStorage.getItem(TYPOGRAPHY_KEY);
    if (!raw) return { ...DEFAULT_TYPOGRAPHY };
    const parsed = JSON.parse(raw) as Partial<TypographySettings>;
    const validPreset = FONT_PRESETS.some((p) => p.id === parsed.fontPreset)
      ? (parsed.fontPreset as FontPresetId)
      : DEFAULT_TYPOGRAPHY.fontPreset;
    const validScale = FONT_SCALES.some((s) => s.id === parsed.fontScale)
      ? (parsed.fontScale as FontScale)
      : DEFAULT_TYPOGRAPHY.fontScale;
    const validTheme = THEME_MODES.some((t) => t.id === parsed.themeMode)
      ? (parsed.themeMode as ThemeMode)
      : DEFAULT_TYPOGRAPHY.themeMode;
    return { fontPreset: validPreset, fontScale: validScale, themeMode: validTheme };
  } catch {
    return { ...DEFAULT_TYPOGRAPHY };
  }
}

export function saveTypographySettings(settings: TypographySettings): void {
  localStorage.setItem(TYPOGRAPHY_KEY, JSON.stringify(settings));
}

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyTypography(settings: TypographySettings): void {
  const preset = FONT_PRESETS.find((p) => p.id === settings.fontPreset) || FONT_PRESETS[0];
  const scale = FONT_SCALES.find((s) => s.id === settings.fontScale) || FONT_SCALES[0];
  const resolvedTheme = resolveTheme(settings.themeMode);

  const root = document.documentElement;
  root.style.setProperty('--font-display', preset.displayFont);
  root.style.setProperty('--font-serif', preset.readingFont);
  root.style.setProperty('--display-weight', String(preset.displayWeight));
  root.style.setProperty('--reading-size', scale.sizePx);
  root.setAttribute('data-theme', resolvedTheme);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', resolvedTheme === 'dark' ? '#121214' : '#F5F4F0');
  }
}
