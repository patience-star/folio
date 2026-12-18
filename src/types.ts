export type SourceType = 'text' | 'url' | 'image' | 'pdf' | 'document' | 'audio';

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

export interface MediaAttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  /** Inline preview data URL for small compressed images (<= 400KB) */
  previewDataUrl?: string;
  /** True when the raw binary Blob is stored in IndexedDB mediaBlobs table */
  storedInBlobStore?: boolean;
}

export interface MediaBlobRecord {
  id: string;
  itemId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  /** Reconstructed Blob for runtime usage (always populated by getMediaBlobsForItem) */
  blob: Blob;
  /** Raw ArrayBuffer persisted to IndexedDB for 100% WebKit / iPadOS / iOS Safari compatibility */
  data?: ArrayBuffer;
  createdAt: number;
}

export type PaperTemplate = 'blank' | 'lined' | 'grid' | 'dotted';

export interface InsertedPage {
  id: string;
  /** 1-based PDF page after which this note page is inserted (0 = before page 1) */
  afterPdfPage: number;
  template: PaperTemplate;
  createdAt: number;
}

export interface StudyItem {
  id: string;
  title: string;
  sourceType: SourceType;
  sourceUrl?: string;
  rawContent: string;
  /** Legacy/primary data URL for compressed image preview */
  mediaDataUrl?: string;
  mediaMimeType?: string;
  mediaFileName?: string;
  /** v1.6: Multiple images, large PDFs, DOCX/PPTX/EPUB, or audio attachments */
  attachments?: MediaAttachmentMeta[];
  /** v1.8: Notes+-style blank/lined/grid study pages inserted right inside PDFs */
  insertedPages?: InsertedPage[];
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

export type AIProvider = 'demo' | 'bridge' | 'gemini' | 'openai';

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

export type MainTab = 'inbox' | 'review' | 'settings';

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

export type InkTool = 'fountain' | 'pen' | 'highlighter' | 'text' | 'eraser' | 'hand';

export interface InkPoint {
  /** Normalized [0..1] coordinate relative to canvas width */
  x: number;
  /** Normalized [0..1] coordinate relative to canvas height */
  y: number;
  /** Stylus pressure [0..1] */
  p: number;
}

export interface InkStroke {
  id: string;
  tool: 'highlighter' | 'pen';
  /** Fine-grained pen rendering style (v1.8 Notes+ engine) */
  penStyle?: 'fountain' | 'ballpoint' | 'highlighter';
  color: string;
  /** Stroke width normalized relative to canvas width */
  width: number;
  opacity: number;
  /** False when captured with real Apple Pencil / hardware stylus pressure */
  simulatedPressure?: boolean;
  /** True when auto-snapped into a crisp straight line */
  straight?: boolean;
  points: InkPoint[];
}

export interface TextNoteBox {
  id: string;
  /** Normalized [0..1] position on the page */
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

export interface AnnotationLayer {
  /** Composite deterministic ID: `${itemId}::${targetKey}` */
  id: string;
  itemId: string;
  targetKey: string;
  strokes: InkStroke[];
  /** On-page floating text/LaTeX notes placed directly on PDF/image pages */
  textBoxes?: TextNoteBox[];
  updatedAt: number;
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
  table:
    | 'items'
    | 'outputs'
    | 'flashcards'
    | 'templates'
    | 'qaMessages'
    | 'coachMessages'
    | 'annotations';
  deletedAt: number;
}

export interface IncomingSharePayload {
  title?: string;
  text?: string;
  url?: string;
  files?: File[];
}
