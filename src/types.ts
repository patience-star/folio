export type SourceType = 'text' | 'url' | 'image' | 'pdf';

export type ItemStatus = 'inbox' | 'organized';

export type OutputFormat = 'markdown' | 'flashcards' | 'checklist' | 'terms';

export interface ChecklistEntry {
  id: string;
  text: string;
  note?: string;
  done: boolean;
}

export interface TermEntry {
  term: string;
  subtitle?: string;
  definition: string;
  example?: string;
}

export interface StudyItem {
  id: string;
  title: string;
  sourceType: SourceType;
  sourceUrl?: string;
  rawContent: string;
  /** Data URL for compressed image preview or PDF metadata preview */
  mediaDataUrl?: string;
  mediaMimeType?: string;
  mediaFileName?: string;
  tags: string[];
  status: ItemStatus;
  starred: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StudyOutput {
  id: string;
  itemId: string;
  templateId: string;
  templateName: string;
  format: OutputFormat;
  /** Markdown text when format === 'markdown' */
  markdown?: string;
  /** Structured checklist items when format === 'checklist' */
  checklist?: ChecklistEntry[];
  /** Structured glossary entries when format === 'terms' */
  terms?: TermEntry[];
  /** Count of cards generated when format === 'flashcards' */
  cardCount?: number;
  summary?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Flashcard {
  id: string;
  itemId: string;
  itemTitle: string;
  front: string;
  back: string;
  hint?: string;
  /** SM-2 spaced repetition state */
  easeFactor: number;
  interval: number; // days
  repetitions: number;
  nextReviewAt: number;
  lastReviewedAt?: number;
  createdAt: number;
}

export interface AITemplate {
  id: string;
  name: string;
  shortName: string;
  description: string;
  format: OutputFormat;
  prompt: string;
  isBuiltIn: boolean;
  createdAt: number;
}

export type AIProvider = 'demo' | 'gemini' | 'openai';

export interface AISettings {
  provider: AIProvider;
  geminiApiKey: string;
  geminiModel: string;
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  autoTag: boolean;
}

export type ReviewRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export type MainTab = 'inbox' | 'review' | 'coach' | 'settings';

export type FontPresetId = 'wenkai' | 'serif' | 'xiaowei' | 'sans';

export type FontScale = 'normal' | 'large' | 'xlarge';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface TypographySettings {
  fontPreset: FontPresetId;
  fontScale: FontScale;
  themeMode: ThemeMode;
}

export interface QAMessage {
  id: string;
  itemId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

export type CoachMode = 'socratic' | 'feynman' | 'exam';

export interface CoachMessage {
  id: string;
  role: 'user' | 'assistant';
  mode: CoachMode;
  content: string;
  createdAt: number;
}

export type SyncProvider = 'none' | 'github-gist' | 'webdav';

export interface SyncSettings {
  provider: SyncProvider;
  /** GitHub Personal Access Token with only `gist` scope */
  githubToken: string;
  /** Existing private Gist ID (auto-created/discovered if empty) */
  githubGistId: string;
  /** WebDAV endpoint URL (e.g. https://dav.jianguoyun.com/dav/Folio/) */
  webdavUrl: string;
  webdavUsername: string;
  webdavPassword: string;
  autoSync: boolean;
  lastSyncedAt?: number;
}

export interface SyncTombstone {
  id: string;
  table: 'items' | 'outputs' | 'flashcards' | 'templates' | 'qaMessages' | 'coachMessages';
  deletedAt: number;
}
