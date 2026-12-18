import Dexie, { type Table } from 'dexie';
import type {
  AISettings,
  AITemplate,
  AnnotationLayer,
  CoachMessage,
  Flashcard,
  MediaBlobRecord,
  QAMessage,
  StudyItem,
  StudyOutput,
  SyncSettings,
  SyncTombstone,
} from '../types';
import { DEFAULT_TEMPLATES } from '../data/defaultTemplates';

class FolioDatabase extends Dexie {
  items!: Table<StudyItem, string>;
  outputs!: Table<StudyOutput, string>;
  flashcards!: Table<Flashcard, string>;
  templates!: Table<AITemplate, string>;
  qaMessages!: Table<QAMessage, string>;
  coachMessages!: Table<CoachMessage, string>;
  tombstones!: Table<SyncTombstone, string>;
  mediaBlobs!: Table<MediaBlobRecord, string>;
  annotations!: Table<AnnotationLayer, string>;

  constructor() {
    super('FolioDB');
    this.version(1).stores({
      items: 'id, status, sourceType, starred, createdAt, updatedAt, *tags',
      outputs: 'id, itemId, templateId, format, createdAt',
      flashcards: 'id, itemId, nextReviewAt, createdAt',
      templates: 'id, isBuiltIn, createdAt',
    });
    this.version(2).stores({
      items: 'id, status, sourceType, starred, createdAt, updatedAt, *tags',
      outputs: 'id, itemId, templateId, format, createdAt',
      flashcards: 'id, itemId, nextReviewAt, createdAt',
      templates: 'id, isBuiltIn, createdAt',
      qaMessages: 'id, itemId, createdAt',
    });
    this.version(3).stores({
      items: 'id, status, sourceType, starred, createdAt, updatedAt, *tags',
      outputs: 'id, itemId, templateId, format, createdAt',
      flashcards: 'id, itemId, nextReviewAt, createdAt',
      templates: 'id, isBuiltIn, createdAt',
      qaMessages: 'id, itemId, createdAt',
      coachMessages: 'id, createdAt',
    });
    this.version(4).stores({
      items: 'id, status, sourceType, starred, createdAt, updatedAt, *tags',
      outputs: 'id, itemId, templateId, format, createdAt',
      flashcards: 'id, itemId, nextReviewAt, createdAt',
      templates: 'id, isBuiltIn, createdAt',
      qaMessages: 'id, itemId, createdAt',
      coachMessages: 'id, createdAt',
      tombstones: 'id, table, deletedAt',
    });
    this.version(5).stores({
      items: 'id, status, sourceType, starred, createdAt, updatedAt, *tags',
      outputs: 'id, itemId, templateId, format, createdAt',
      flashcards: 'id, itemId, nextReviewAt, createdAt',
      templates: 'id, isBuiltIn, createdAt',
      qaMessages: 'id, itemId, createdAt',
      coachMessages: 'id, createdAt',
      tombstones: 'id, table, deletedAt',
      mediaBlobs: 'id, itemId, createdAt',
    });
    this.version(6).stores({
      items: 'id, status, sourceType, starred, createdAt, updatedAt, *tags',
      outputs: 'id, itemId, templateId, format, createdAt',
      flashcards: 'id, itemId, nextReviewAt, createdAt',
      templates: 'id, isBuiltIn, createdAt',
      qaMessages: 'id, itemId, createdAt',
      coachMessages: 'id, createdAt',
      tombstones: 'id, table, deletedAt',
      mediaBlobs: 'id, itemId, createdAt',
      annotations: 'id, itemId, targetKey, updatedAt',
    });
  }
}

export const db = new FolioDatabase();

const SETTINGS_KEY = 'folio.ai.settings.v1';
const SYNC_SETTINGS_KEY = 'folio.sync.settings.v15';
const DEMO_CLEANUP_KEY = 'folio.demo.cleaned.v15';

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'bridge',
  geminiApiKey: '',
  geminiModel: 'gemini-4-hydrogen',
  openaiBaseUrl: 'https://models.github.ai/inference',
  openaiApiKey: '',
  openaiModel: 'openai/gpt-4o-mini',
  autoTag: true,
};

export const DEFAULT_SYNC_SETTINGS: SyncSettings = {
  provider: 'none',
  githubToken: '',
  githubGistId: '',
  webdavUrl: '',
  webdavUsername: '',
  webdavPassword: '',
  autoSync: false,
  lastSyncedAt: undefined,
};

export function loadAISettings(): AISettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_AI_SETTINGS };
    return { ...DEFAULT_AI_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_AI_SETTINGS };
  }
}

export function saveAISettings(settings: AISettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadSyncSettings(): SyncSettings {
  try {
    const raw = localStorage.getItem(SYNC_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SYNC_SETTINGS };
    return { ...DEFAULT_SYNC_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SYNC_SETTINGS };
  }
}

export function saveSyncSettings(settings: SyncSettings): void {
  localStorage.setItem(SYNC_SETTINGS_KEY, JSON.stringify(settings));
}

export async function initializeDatabase(): Promise<void> {
  const existingTemplates = await db.templates.count();
  if (existingTemplates === 0) {
    await db.templates.bulkPut(DEFAULT_TEMPLATES);
  }

  if (!localStorage.getItem(DEMO_CLEANUP_KEY)) {
    await db.transaction(
      'rw',
      [db.items, db.outputs, db.flashcards, db.qaMessages],
      async () => {
        const legacyItems = await db.items.filter((i) => i.id.startsWith('demo-item-')).primaryKeys();
        const legacyOutputs = await db.outputs.filter((o) => o.id.startsWith('demo-out-')).primaryKeys();
        const legacyCards = await db.flashcards.filter((c) => c.id.startsWith('demo-card-')).primaryKeys();
        if (legacyItems.length) {
          await db.items.bulkDelete(legacyItems);
          for (const itemId of legacyItems) {
            await db.outputs.where('itemId').equals(itemId).delete();
            await db.flashcards.where('itemId').equals(itemId).delete();
            await db.qaMessages.where('itemId').equals(itemId).delete();
          }
        }
        if (legacyOutputs.length) await db.outputs.bulkDelete(legacyOutputs);
        if (legacyCards.length) await db.flashcards.bulkDelete(legacyCards);
      }
    );
    localStorage.setItem(DEMO_CLEANUP_KEY, '1');
  }
}

type StoredMediaBlobRecord = Omit<MediaBlobRecord, 'blob'> & {
  blob?: Blob;
  data?: ArrayBuffer;
};

export async function saveMediaBlobs(records: MediaBlobRecord[]): Promise<void> {
  if (!records.length) return;
  // Convert Blob/File to pure ArrayBuffer before IndexedDB transaction so iOS/iPadOS Safari
  // WebKit never throws "UnknownError: Error preparing Blob/File data to be stored in object store".
  const storable: StoredMediaBlobRecord[] = await Promise.all(
    records.map(async (rec) => {
      const data =
        rec.data instanceof ArrayBuffer
          ? rec.data
          : rec.blob
            ? await rec.blob.arrayBuffer()
            : new ArrayBuffer(0);
      return {
        id: rec.id,
        itemId: rec.itemId,
        name: rec.name,
        mimeType: rec.mimeType || rec.blob?.type || 'application/octet-stream',
        sizeBytes: rec.sizeBytes || data.byteLength,
        data,
        createdAt: rec.createdAt,
      };
    })
  );

  try {
    await db.mediaBlobs.bulkPut(storable as unknown as MediaBlobRecord[]);
  } catch (err) {
    if (err instanceof Error && /quota/i.test(err.name + err.message)) {
      throw new Error('浏览器本地存储空间不足，请清理部分旧大附件后重试。');
    }
    throw err;
  }
}

export async function getMediaBlobsForItem(itemId: string): Promise<MediaBlobRecord[]> {
  const raw = (await db.mediaBlobs
    .where('itemId')
    .equals(itemId)
    .toArray()) as unknown as StoredMediaBlobRecord[];

  const normalized: MediaBlobRecord[] = [];
  for (const rec of raw) {
    const mime = rec.mimeType || 'application/octet-stream';
    if (rec.data instanceof ArrayBuffer) {
      normalized.push({
        id: rec.id,
        itemId: rec.itemId,
        name: rec.name,
        mimeType: mime,
        sizeBytes: rec.sizeBytes || rec.data.byteLength,
        data: rec.data,
        blob: new Blob([rec.data], { type: mime }),
        createdAt: rec.createdAt,
      });
    } else if (ArrayBuffer.isView(rec.data)) {
      const view = rec.data as Uint8Array;
      const copy = new ArrayBuffer(view.byteLength);
      new Uint8Array(copy).set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
      normalized.push({
        id: rec.id,
        itemId: rec.itemId,
        name: rec.name,
        mimeType: mime,
        sizeBytes: rec.sizeBytes || copy.byteLength,
        data: copy,
        blob: new Blob([copy], { type: mime }),
        createdAt: rec.createdAt,
      });
    } else if (rec.blob instanceof Blob) {
      normalized.push({
        id: rec.id,
        itemId: rec.itemId,
        name: rec.name,
        mimeType: mime,
        sizeBytes: rec.sizeBytes || rec.blob.size,
        blob: rec.blob,
        createdAt: rec.createdAt,
      });
    }
  }
  return normalized;
}

export async function getAnnotationsForItem(itemId: string): Promise<AnnotationLayer[]> {
  return db.annotations.where('itemId').equals(itemId).toArray();
}

export async function saveAnnotationLayer(layer: AnnotationLayer): Promise<void> {
  await db.annotations.put(layer);
}

export async function deleteItemCascade(itemId: string): Promise<void> {
  const now = Date.now();
  await db.transaction(
    'rw',
    [db.items, db.outputs, db.flashcards, db.qaMessages, db.mediaBlobs, db.annotations, db.tombstones],
    async () => {
      const outKeys = await db.outputs.where('itemId').equals(itemId).primaryKeys();
      const cardKeys = await db.flashcards.where('itemId').equals(itemId).primaryKeys();
      const qaKeys = await db.qaMessages.where('itemId').equals(itemId).primaryKeys();
      const annKeys = await db.annotations.where('itemId').equals(itemId).primaryKeys();

      await db.items.delete(itemId);
      await db.outputs.where('itemId').equals(itemId).delete();
      await db.flashcards.where('itemId').equals(itemId).delete();
      await db.qaMessages.where('itemId').equals(itemId).delete();
      await db.mediaBlobs.where('itemId').equals(itemId).delete();
      await db.annotations.where('itemId').equals(itemId).delete();

      const graves: SyncTombstone[] = [
        { id: itemId, table: 'items', deletedAt: now },
        ...outKeys.map((id) => ({ id, table: 'outputs' as const, deletedAt: now })),
        ...cardKeys.map((id) => ({ id, table: 'flashcards' as const, deletedAt: now })),
        ...qaKeys.map((id) => ({ id, table: 'qaMessages' as const, deletedAt: now })),
        ...annKeys.map((id) => ({ id, table: 'annotations' as const, deletedAt: now })),
      ];
      await db.tombstones.bulkPut(graves);
    }
  );
}

export async function deleteTemplateTracked(id: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', [db.templates, db.tombstones], async () => {
    await db.templates.delete(id);
    await db.tombstones.put({ id, table: 'templates', deletedAt: now });
  });
}

export async function clearQATracked(itemId: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', [db.qaMessages, db.tombstones], async () => {
    const keys = await db.qaMessages.where('itemId').equals(itemId).primaryKeys();
    await db.qaMessages.where('itemId').equals(itemId).delete();
    if (keys.length) {
      await db.tombstones.bulkPut(
        keys.map((id) => ({ id, table: 'qaMessages' as const, deletedAt: now }))
      );
    }
  });
}

export async function clearCoachTracked(): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', [db.coachMessages, db.tombstones], async () => {
    const keys = await db.coachMessages.toCollection().primaryKeys();
    await db.coachMessages.clear();
    if (keys.length) {
      await db.tombstones.bulkPut(
        keys.map((id) => ({ id, table: 'coachMessages' as const, deletedAt: now }))
      );
    }
  });
}

export interface FolioBackupPayload {
  version: 4;
  exportedAt: string;
  items: StudyItem[];
  outputs: StudyOutput[];
  flashcards: Flashcard[];
  templates: AITemplate[];
  qaMessages: QAMessage[];
  coachMessages: CoachMessage[];
  annotations?: AnnotationLayer[];
  tombstones?: SyncTombstone[];
}

export async function getFullVaultPayload(): Promise<FolioBackupPayload> {
  const [items, outputs, flashcards, templates, qaMessages, coachMessages, annotations, tombstones] =
    await Promise.all([
      db.items.toArray(),
      db.outputs.toArray(),
      db.flashcards.toArray(),
      db.templates.toArray(),
      db.qaMessages.toArray(),
      db.coachMessages.toArray(),
      db.annotations.toArray(),
      db.tombstones.toArray(),
    ]);

  // Keep cloud sync JSON sleek: strip oversized inline base64 (> 600KB) while keeping all text, notes, and compressed thumbnails
  const syncFriendlyItems = items.map((item) => {
    const cleanMedia =
      item.mediaDataUrl && item.mediaDataUrl.length > 600_000 ? undefined : item.mediaDataUrl;
    const cleanAttachments = item.attachments?.map((att) => ({
      ...att,
      previewDataUrl:
        att.previewDataUrl && att.previewDataUrl.length > 450_000 ? undefined : att.previewDataUrl,
    }));
    return { ...item, mediaDataUrl: cleanMedia, attachments: cleanAttachments };
  });

  return {
    version: 4,
    exportedAt: new Date().toISOString(),
    items: syncFriendlyItems,
    outputs,
    flashcards,
    templates,
    qaMessages,
    coachMessages,
    annotations,
    tombstones,
  };
}

export async function applyVaultPayload(payload: FolioBackupPayload): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.items,
      db.outputs,
      db.flashcards,
      db.templates,
      db.qaMessages,
      db.coachMessages,
      db.annotations,
      db.tombstones,
    ],
    async () => {
      await db.items.clear();
      await db.outputs.clear();
      await db.flashcards.clear();
      await db.templates.clear();
      await db.qaMessages.clear();
      await db.coachMessages.clear();
      await db.annotations.clear();
      await db.tombstones.clear();

      if (payload.items.length) await db.items.bulkPut(payload.items);
      if (payload.outputs.length) await db.outputs.bulkPut(payload.outputs);
      if (payload.flashcards.length) await db.flashcards.bulkPut(payload.flashcards);
      if (payload.templates.length) {
        await db.templates.bulkPut(payload.templates);
      } else {
        await db.templates.bulkPut(DEFAULT_TEMPLATES);
      }
      if (payload.qaMessages.length) await db.qaMessages.bulkPut(payload.qaMessages);
      if (payload.coachMessages.length) await db.coachMessages.bulkPut(payload.coachMessages);
      if (payload.annotations?.length) await db.annotations.bulkPut(payload.annotations);
      if (payload.tombstones?.length) await db.tombstones.bulkPut(payload.tombstones);
    }
  );
}

export async function exportFullBackupJson(): Promise<string> {
  const payload = await getFullVaultPayload();
  return JSON.stringify(payload, null, 2);
}

export async function importFullBackupJson(rawJson: string): Promise<{ items: number; flashcards: number }> {
  const parsed = JSON.parse(rawJson) as Partial<FolioBackupPayload>;
  if (!parsed || !Array.isArray(parsed.items)) {
    throw new Error('备份文件格式无效：缺少 items 数据');
  }

  await db.transaction(
    'rw',
    [
      db.items,
      db.outputs,
      db.flashcards,
      db.templates,
      db.qaMessages,
      db.coachMessages,
      db.annotations,
      db.tombstones,
    ],
    async () => {
      if (parsed.items?.length) await db.items.bulkPut(parsed.items);
      if (parsed.outputs?.length) await db.outputs.bulkPut(parsed.outputs);
      if (parsed.flashcards?.length) await db.flashcards.bulkPut(parsed.flashcards);
      if (parsed.templates?.length) await db.templates.bulkPut(parsed.templates);
      if (parsed.qaMessages?.length) await db.qaMessages.bulkPut(parsed.qaMessages);
      if (parsed.coachMessages?.length) await db.coachMessages.bulkPut(parsed.coachMessages);
      if (parsed.annotations?.length) await db.annotations.bulkPut(parsed.annotations);
      if (parsed.tombstones?.length) await db.tombstones.bulkPut(parsed.tombstones);
    }
  );

  return {
    items: parsed.items.length,
    flashcards: parsed.flashcards?.length ?? 0,
  };
}

export function exportItemToMarkdown(
  item: StudyItem,
  outputs: StudyOutput[],
  cards: Flashcard[]
): string {
  const lines: string[] = [];
  lines.push(`# ${item.title}`);
  lines.push('');
  if (item.tags.length > 0) {
    lines.push(`**标签**：${item.tags.map((t) => `#${t}`).join(' ')}`);
  }
  if (item.sourceUrl) {
    lines.push(`**来源链接**：${item.sourceUrl}`);
  }
  lines.push('');

  for (const out of outputs) {
    lines.push(`## ${out.templateName}`);
    lines.push('');
    if (out.format === 'markdown' && out.markdown) {
      lines.push(out.markdown);
    } else if (out.format === 'checklist' && out.checklist) {
      for (const entry of out.checklist) {
        lines.push(`- [${entry.done ? 'x' : ' '}] ${entry.text}${entry.note ? ` — _${entry.note}_` : ''}`);
      }
    } else if (out.format === 'terms' && out.terms) {
      for (const t of out.terms) {
        lines.push(`- **${t.term}**${t.subtitle ? `（${t.subtitle}）` : ''}：${t.definition}`);
        if (t.example) lines.push(`  - 例：${t.example}`);
      }
    } else if (out.format === 'flashcards' && cards.length > 0) {
      for (const c of cards) {
        lines.push(`- **问**：${c.front}`);
        lines.push(`  - **答**：${c.back}`);
      }
    }
    lines.push('');
  }

  lines.push('---');
  lines.push('## 原始资料');
  lines.push('');
  lines.push(item.rawContent || '（图片/附件资料）');
  return lines.join('\n');
}

export function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
