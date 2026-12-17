import Dexie, { type Table } from 'dexie';
import type {
  AISettings,
  AITemplate,
  CoachMessage,
  Flashcard,
  QAMessage,
  StudyItem,
  StudyOutput,
} from '../types';
import { DEFAULT_TEMPLATES } from '../data/defaultTemplates';
import { DEMO_FLASHCARDS, DEMO_ITEMS, DEMO_OUTPUTS } from '../data/demoSeed';

class FolioDatabase extends Dexie {
  items!: Table<StudyItem, string>;
  outputs!: Table<StudyOutput, string>;
  flashcards!: Table<Flashcard, string>;
  templates!: Table<AITemplate, string>;
  qaMessages!: Table<QAMessage, string>;
  coachMessages!: Table<CoachMessage, string>;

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
  }
}

export const db = new FolioDatabase();

const SETTINGS_KEY = 'folio.ai.settings.v1';
const SEEDED_KEY = 'folio.seeded.v1';

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'demo',
  geminiApiKey: '',
  geminiModel: 'gemini-4-hydrogen',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiApiKey: '',
  openaiModel: 'gpt-4o-mini',
  autoTag: true,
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

export async function initializeDatabase(): Promise<void> {
  const existingTemplates = await db.templates.count();
  if (existingTemplates === 0) {
    await db.templates.bulkPut(DEFAULT_TEMPLATES);
  }

  const alreadySeeded = localStorage.getItem(SEEDED_KEY);
  if (!alreadySeeded) {
    const itemCount = await db.items.count();
    if (itemCount === 0) {
      await db.transaction('rw', db.items, db.outputs, db.flashcards, async () => {
        await db.items.bulkPut(DEMO_ITEMS);
        await db.outputs.bulkPut(DEMO_OUTPUTS);
        await db.flashcards.bulkPut(DEMO_FLASHCARDS);
      });
    }
    localStorage.setItem(SEEDED_KEY, '1');
  }
}

export async function resetDemoData(): Promise<void> {
  await db.transaction('rw', db.items, db.outputs, db.flashcards, db.templates, async () => {
    await db.items.bulkPut(DEMO_ITEMS);
    await db.outputs.bulkPut(DEMO_OUTPUTS);
    await db.flashcards.bulkPut(DEMO_FLASHCARDS);
    await db.templates.bulkPut(DEFAULT_TEMPLATES);
  });
}

export async function deleteItemCascade(itemId: string): Promise<void> {
  await db.transaction('rw', db.items, db.outputs, db.flashcards, db.qaMessages, async () => {
    await db.items.delete(itemId);
    await db.outputs.where('itemId').equals(itemId).delete();
    await db.flashcards.where('itemId').equals(itemId).delete();
    await db.qaMessages.where('itemId').equals(itemId).delete();
  });
}

export interface FolioBackupPayload {
  version: 3;
  exportedAt: string;
  items: StudyItem[];
  outputs: StudyOutput[];
  flashcards: Flashcard[];
  templates: AITemplate[];
  qaMessages: QAMessage[];
  coachMessages: CoachMessage[];
}

export async function exportFullBackupJson(): Promise<string> {
  const [items, outputs, flashcards, templates, qaMessages, coachMessages] = await Promise.all([
    db.items.toArray(),
    db.outputs.toArray(),
    db.flashcards.toArray(),
    db.templates.toArray(),
    db.qaMessages.toArray(),
    db.coachMessages.toArray(),
  ]);

  const payload: FolioBackupPayload = {
    version: 3,
    exportedAt: new Date().toISOString(),
    items,
    outputs,
    flashcards,
    templates,
    qaMessages,
    coachMessages,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importFullBackupJson(rawJson: string): Promise<{ items: number; flashcards: number }> {
  const parsed = JSON.parse(rawJson) as Partial<FolioBackupPayload>;
  if (!parsed || !Array.isArray(parsed.items)) {
    throw new Error('备份文件格式无效：缺少 items 数据');
  }

  await db.transaction(
    'rw',
    [db.items, db.outputs, db.flashcards, db.templates, db.qaMessages, db.coachMessages],
    async () => {
      if (parsed.items?.length) await db.items.bulkPut(parsed.items);
      if (parsed.outputs?.length) await db.outputs.bulkPut(parsed.outputs);
      if (parsed.flashcards?.length) await db.flashcards.bulkPut(parsed.flashcards);
      if (parsed.templates?.length) await db.templates.bulkPut(parsed.templates);
      if (parsed.qaMessages?.length) await db.qaMessages.bulkPut(parsed.qaMessages);
      if (parsed.coachMessages?.length) await db.coachMessages.bulkPut(parsed.coachMessages);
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
