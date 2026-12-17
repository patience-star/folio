import { GoogleGenAI } from '@google/genai';
import type {
  AISettings,
  AITemplate,
  ChecklistEntry,
  CoachMessage,
  CoachMode,
  Flashcard,
  OutputFormat,
  QAMessage,
  StudyItem,
  StudyOutput,
  TermEntry,
} from '../types';
import { blobToBase64, dataUrlToBase64 } from './media';
import { getMediaBlobsForItem, uid } from './db';

export interface GeneratedCardDraft {
  front: string;
  back: string;
  hint?: string;
}

export interface AIOrganizeResult {
  tags: string[];
  markdown?: string;
  checklist?: ChecklistEntry[];
  terms?: TermEntry[];
  flashcards?: GeneratedCardDraft[];
  summary?: string;
  usedProvider: string;
}

export interface FreeAPIPreset {
  id: string;
  name: string;
  badge: string;
  description: string;
  provider: 'gemini' | 'openai';
  baseUrl?: string;
  model: string;
  signupUrl: string;
  signupLabel: string;
}

export const FREE_API_PRESETS: FreeAPIPreset[] = [
  {
    id: 'github-models',
    name: 'GitHub Models',
    badge: '用现有 GitHub 账号免费',
    description: '无需注册新平台！直接用你的 GitHub 账号创建带 models:read 权限的 Token 即可免费调用。',
    provider: 'openai',
    baseUrl: 'https://models.github.ai/inference',
    model: 'openai/gpt-4o-mini',
    signupUrl: 'https://github.com/settings/personal-access-tokens/new',
    signupLabel: '去 GitHub 生成免费 Token',
  },
  {
    id: 'google-ai-studio',
    name: 'Google AI Studio',
    badge: '免费看图/读 PDF/听音频',
    description: '登录个人 Google 账号免费生成 Gemini Key（免绑卡），多模态理解图片/PDF/录音最强。',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    signupUrl: 'https://aistudio.google.com/apikey',
    signupLabel: '去 AI Studio 领免费 Key',
  },
  {
    id: 'zhipu-free',
    name: '智谱 BigModel',
    badge: '国内直连免费模型',
    description: '国内网络直连免代理，注册即享 GLM-4-Flash 永久免费额度（另有视觉模型 glm-4v-flash）。',
    provider: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    signupUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    signupLabel: '去智谱领免费 Key',
  },
  {
    id: 'siliconflow-free',
    name: '硅基流动 SiliconFlow',
    badge: '国内直连开源免费层',
    description: '国内高速直连，提供 Qwen / DeepSeek 开源轻量模型免费额度。',
    provider: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    signupUrl: 'https://cloud.siliconflow.cn/account/ak',
    signupLabel: '去硅基流动领 Key',
  },
  {
    id: 'ollama-local',
    name: '本地 Ollama',
    badge: '100% 离线免费',
    description: '连接自己电脑本地运行的开源模型（需开启 OLLAMA_ORIGINS=*）。',
    provider: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    signupUrl: 'https://ollama.com/',
    signupLabel: '了解 Ollama',
  },
];

export const WEB_AI_PORTALS = [
  { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
  { name: '豆包', url: 'https://www.doubao.com/chat/' },
  { name: 'Kimi', url: 'https://kimi.moonshot.cn/' },
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/' },
];

export async function organizeWithAI(
  item: StudyItem,
  template: AITemplate,
  settings: AISettings
): Promise<AIOrganizeResult> {
  if (settings.provider === 'demo') {
    return runLocalOfflineOrganize(item, template);
  }

  if (settings.provider === 'bridge') {
    throw new Error('BRIDGE_MODE_REQUIRED');
  }

  if (settings.provider === 'gemini') {
    if (!settings.geminiApiKey.trim()) {
      throw new Error('请先在「设置」中填写你的 Gemini API Key，或切换为「免费网页 AI 桥接」模式。');
    }
    return runGeminiOrganize(item, template, settings);
  }

  if (!settings.openaiApiKey.trim()) {
    throw new Error('请先在「设置」中填写你的 API Key（支持 GitHub Models / 智谱等免费预设），或切换为「免费网页 AI 桥接」。');
  }
  return runOpenAICompatibleOrganize(item, template, settings);
}

/* ============================================================================
 * 0. Zero-Cost Web AI Account Bridge (Copy Prompt -> User's Free AI -> Paste Back)
 * ========================================================================== */

export function buildBridgePrompt(item: StudyItem, template: AITemplate): string {
  const formatGuide: Record<OutputFormat, string> = {
    markdown:
      '请直接输出排版优美的中文 Markdown（涉及数学公式请用 LaTeX：$...$ 或 $$...$$）。',
    flashcards:
      '请严格按以下 JSON 格式输出（仅输出 JSON 代码块即可）：\n```json\n{\n  "tags": ["标签1", "标签2"],\n  "summary": "一句话总结",\n  "cards": [\n    { "front": "具体问题（可用 LaTeX）", "back": "准确答案", "hint": "简短提示" }\n  ]\n}\n```',
    checklist:
      '请严格按以下 JSON 格式输出（仅输出 JSON 代码块即可）：\n```json\n{\n  "tags": ["标签1", "标签2"],\n  "steps": [\n    { "text": "以动词开头的实操步骤", "note": "关键细节或避坑提示" }\n  ]\n}\n```',
    terms:
      '请严格按以下 JSON 格式输出（仅输出 JSON 代码块即可）：\n```json\n{\n  "tags": ["标签1", "标签2"],\n  "terms": [\n    { "term": "核心术语", "subtitle": "英文/公式", "definition": "精准定义", "example": "使用例子" }\n  ]\n}\n```',
  };

  const parts: string[] = [
    `请帮我按【${template.name}】整理下面这份学习资料。`,
    `要求：${template.prompt}`,
    `输出规范：${formatGuide[template.format]}`,
    `资料标题：${item.title}`,
  ];
  if (item.sourceUrl) parts.push(`来源链接：${item.sourceUrl}`);
  if (item.rawContent.trim()) {
    parts.push(`资料正文：\n${item.rawContent.trim().slice(0, 28_000)}`);
  } else {
    parts.push('（提示：这份资料为图片/附件，可在你的免费 AI 聊天框里顺手把原图或文档一起发给它）');
  }
  return parts.join('\n\n');
}

export function parseBridgeResponse(rawText: string, template: AITemplate): AIOrganizeResult {
  const cleaned = rawText.trim();
  if (!cleaned) {
    throw new Error('请先粘贴网页 AI 返回的内容。');
  }

  // Try structured JSON first for all formats
  try {
    return parseStructuredResponse(cleaned, template.format, '网页 AI 账号桥接');
  } catch {
    // Graceful smart fallback if user's web AI replied in plain Markdown instead of JSON
    if (template.format === 'markdown') {
      return { tags: [], markdown: cleaned, usedProvider: '网页 AI 账号桥接' };
    }

    if (template.format === 'checklist') {
      const lines = cleaned
        .split('\n')
        .map((l) => l.replace(/^[-*•\d.)、\s[\]xX]+/, '').trim())
        .filter((l) => l.length >= 3);
      if (lines.length > 0) {
        return {
          tags: [],
          checklist: lines.slice(0, 15).map((text) => ({ id: uid('ck'), text, done: false })),
          usedProvider: '网页 AI 账号桥接',
        };
      }
    }

    if (template.format === 'flashcards') {
      // Parse Q/A pairs written in Chinese or English Markdown
      const pairs: GeneratedCardDraft[] = [];
      const regex = /(?:问|Q\d*|问题)[：:]\s*([^\n]+)\n+(?:答|A\d*|答案)[：:]\s*([^\n]+)/gi;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(cleaned)) !== null) {
        pairs.push({ front: m[1].trim(), back: m[2].trim() });
      }
      if (pairs.length > 0) {
        return {
          tags: [],
          flashcards: pairs,
          summary: `已从网页 AI 回复中自动解析 ${pairs.length} 张闪卡并加入复习队列。`,
          usedProvider: '网页 AI 账号桥接',
        };
      }
    }

    throw new Error(
      '未能识别其中的结构化格式。请确认你复制了网页 AI 输出的完整 JSON 代码块，或切到「结构化精华笔记」模板直接导入任意 Markdown。'
    );
  }
}

/* ============================================================================
 * 1. Gemini Interactions API (@google/genai >= 3.x) — Full Multimodal + 18MB Blobs
 * ========================================================================== */

function getResponseSchema(format: OutputFormat): Record<string, unknown> {
  if (format === 'flashcards') {
    return {
      type: 'object',
      properties: {
        tags: { type: 'array', items: { type: 'string' } },
        summary: { type: 'string' },
        cards: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              front: { type: 'string' },
              back: { type: 'string' },
              hint: { type: 'string' },
            },
            required: ['front', 'back'],
          },
        },
      },
      required: ['tags', 'cards'],
    };
  }

  if (format === 'checklist') {
    return {
      type: 'object',
      properties: {
        tags: { type: 'array', items: { type: 'string' } },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              note: { type: 'string' },
            },
            required: ['text'],
          },
        },
      },
      required: ['tags', 'steps'],
    };
  }

  if (format === 'terms') {
    return {
      type: 'object',
      properties: {
        tags: { type: 'array', items: { type: 'string' } },
        terms: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              term: { type: 'string' },
              subtitle: { type: 'string' },
              definition: { type: 'string' },
              example: { type: 'string' },
            },
            required: ['term', 'definition'],
          },
        },
      },
      required: ['tags', 'terms'],
    };
  }

  return {
    type: 'object',
    properties: {
      tags: { type: 'array', items: { type: 'string' } },
      markdown: { type: 'string' },
    },
    required: ['tags', 'markdown'],
  };
}

function buildInstructionPrompt(item: StudyItem, template: AITemplate): string {
  const formatHint: Record<OutputFormat, string> = {
    markdown:
      '返回 JSON 对象：{ "tags": ["2~4个中文短标签"], "markdown": "排版优雅的中文 Markdown 正文" }',
    flashcards:
      '返回 JSON 对象：{ "tags": ["2~4个中文短标签"], "summary": "一句话总结生成的复习重点", "cards": [{ "front": "清晰的问题", "back": "准确精炼的答案", "hint": "可选简短提示" }] }',
    checklist:
      '返回 JSON 对象：{ "tags": ["2~4个中文短标签"], "steps": [{ "text": "以动词开头的实操步骤", "note": "补充细节或避坑提示" }] }',
    terms:
      '返回 JSON 对象：{ "tags": ["2~4个中文短标签"], "terms": [{ "term": "核心术语", "subtitle": "英文/公式/副标题", "definition": "精准的一句话定义", "example": "具体例子或应用场景" }] }',
  };

  const parts: string[] = [
    `当前整理模板：${template.name}`,
    `整理要求：${template.prompt}`,
    `输出规范（必须严格输出合法 JSON，不要额外包裹解释说明）：${formatHint[template.format]}`,
    `资料标题：${item.title}`,
  ];

  if (item.sourceUrl) {
    parts.push(`来源链接：${item.sourceUrl}`);
  }
  if (item.rawContent.trim()) {
    parts.push(`资料内容：\n${item.rawContent.trim().slice(0, 60_000)}`);
  } else if (item.sourceType === 'image') {
    parts.push('请直接识别并理解附带的图片内容（例如书页、课件或截图），然后按模板要求整理。');
  } else if (item.sourceType === 'audio') {
    parts.push('请先听取并理解附带的音频录音内容，再按模板要求整理成学习资料。');
  } else if (item.sourceType === 'pdf' || item.sourceType === 'document') {
    parts.push('请直接阅读附带的文档，然后按模板要求整理。');
  }

  return parts.join('\n\n');
}

async function buildGeminiMediaBlocks(item: StudyItem): Promise<Array<Record<string, unknown>>> {
  const blocks: Array<Record<string, unknown>> = [];
  const MAX_INLINE_BYTES = 18 * 1024 * 1024;

  // 1. Multi-image attachments stored as compressed previews
  const imagePrevs = (item.attachments || []).filter(
    (a) => a.mimeType.startsWith('image/') && a.previewDataUrl
  );
  if (imagePrevs.length > 0) {
    for (const img of imagePrevs.slice(0, 10)) {
      blocks.push({
        type: 'image',
        mime_type: img.mimeType || 'image/jpeg',
        data: dataUrlToBase64(img.previewDataUrl!),
      });
    }
  } else if (item.sourceType === 'image' && item.mediaDataUrl) {
    blocks.push({
      type: 'image',
      mime_type: item.mediaMimeType || 'image/jpeg',
      data: dataUrlToBase64(item.mediaDataUrl),
    });
  }

  // 2. Binary PDF or Audio blobs from Dexie mediaBlobs store (up to 18MB inline)
  const blobs = await getMediaBlobsForItem(item.id);
  for (const rec of blobs) {
    if (rec.sizeBytes > MAX_INLINE_BYTES) continue;
    if (rec.mimeType === 'application/pdf') {
      blocks.push({
        type: 'document',
        mime_type: 'application/pdf',
        data: await blobToBase64(rec.blob),
      });
    } else if (rec.mimeType.startsWith('audio/')) {
      blocks.push({
        type: 'audio',
        mime_type: rec.mimeType,
        data: await blobToBase64(rec.blob),
      });
    }
  }

  // Legacy inline PDF fallback
  if (blobs.length === 0 && item.sourceType === 'pdf' && item.mediaDataUrl) {
    blocks.push({
      type: 'document',
      mime_type: 'application/pdf',
      data: dataUrlToBase64(item.mediaDataUrl),
    });
  }

  return blocks;
}

async function runGeminiOrganize(
  item: StudyItem,
  template: AITemplate,
  settings: AISettings
): Promise<AIOrganizeResult> {
  const ai = new GoogleGenAI({ apiKey: settings.geminiApiKey.trim() });
  const model = settings.geminiModel.trim() || 'gemini-4-hydrogen';

  const mediaBlocks = await buildGeminiMediaBlocks(item);
  const inputBlocks: Array<Record<string, unknown>> = [
    { type: 'text', text: buildInstructionPrompt(item, template) },
    ...mediaBlocks,
  ];

  const useUrlContext = Boolean(item.sourceType === 'url' && item.sourceUrl && !item.rawContent.trim());

  const params: Record<string, unknown> = {
    model,
    system_instruction:
      '你是 Folio（折页）的极简学术与学习整理助手。你的目标是将杂乱的学习资料提炼成高密度、极易复习的书刊级结构化知识，杜绝废话。凡涉及数学公式、算法复杂度、物理化学符号时，请优雅地使用标准 LaTeX 语法（行内用 $...$，独立公式用 $$...$$）。',
    input: inputBlocks,
  };

  if (useUrlContext) {
    params.tools = [{ type: 'url_context' }];
  } else {
    params.response_format = {
      type: 'text',
      mime_type: 'application/json',
      schema: getResponseSchema(template.format),
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const interaction = await (ai.interactions as any).create(params);
  const rawText = String(interaction?.output_text ?? '');
  if (!rawText.trim()) {
    throw new Error('Gemini 返回内容为空，请检查模型名称或稍后重试。');
  }

  return parseStructuredResponse(rawText, template.format, `Gemini (${model})`);
}

/* ============================================================================
 * 2. OpenAI-Compatible API (GitHub Models / Zhipu / SiliconFlow / OpenAI / Ollama)
 * ========================================================================== */

async function runOpenAICompatibleOrganize(
  item: StudyItem,
  template: AITemplate,
  settings: AISettings
): Promise<AIOrganizeResult> {
  const baseUrl = (settings.openaiBaseUrl.trim() || 'https://models.github.ai/inference').replace(
    /\/+$/,
    ''
  );
  const model = settings.openaiModel.trim() || 'openai/gpt-4o-mini';

  const userContent: Array<Record<string, unknown>> = [
    { type: 'text', text: buildInstructionPrompt(item, template) },
  ];

  const imagePrevs = (item.attachments || []).filter(
    (a) => a.mimeType.startsWith('image/') && a.previewDataUrl
  );
  if (imagePrevs.length > 0) {
    for (const img of imagePrevs.slice(0, 6)) {
      userContent.push({ type: 'image_url', image_url: { url: img.previewDataUrl } });
    }
  } else if (item.sourceType === 'image' && item.mediaDataUrl) {
    userContent.push({ type: 'image_url', image_url: { url: item.mediaDataUrl } });
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.openaiApiKey.trim()}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      messages: [
        {
          role: 'system',
          content:
            '你是 Folio（折页）的极简学术与学习整理助手。请严格按照要求仅输出合法 JSON，数学公式使用标准 LaTeX（行内 $...$，独立 $$...$$）。',
        },
        {
          role: 'user',
          content: userContent.length === 1 ? userContent[0].text : userContent,
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`接口请求失败（HTTP ${response.status}）：${errText.slice(0, 180) || response.statusText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data.choices?.[0]?.message?.content ?? '';
  if (!rawText.trim()) {
    throw new Error('模型返回内容为空，请检查接口配置。');
  }

  return parseStructuredResponse(rawText, template.format, model);
}

/* ============================================================================
 * 3. Safe JSON Extraction & Normalization
 * ========================================================================== */

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch?.[1]) {
      return JSON.parse(fenceMatch[1].trim()) as Record<string, unknown>;
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('未能解析 AI 返回的结构化 JSON');
  }
}

function parseStructuredResponse(
  rawText: string,
  format: OutputFormat,
  usedProvider: string
): AIOrganizeResult {
  let obj: Record<string, unknown>;
  try {
    obj = extractJsonObject(rawText);
  } catch {
    if (format === 'markdown') {
      return {
        tags: [],
        markdown: rawText.trim(),
        usedProvider,
      };
    }
    throw new Error('AI 返回格式不符合结构化要求，请重试一次。');
  }

  const tags = Array.isArray(obj.tags)
    ? obj.tags
        .map((t) => String(t).trim())
        .filter(Boolean)
        .slice(0, 4)
    : [];

  if (format === 'flashcards') {
    const rawCards = Array.isArray(obj.cards)
      ? obj.cards
      : Array.isArray(obj.flashcards)
        ? obj.flashcards
        : [];
    const flashcards: GeneratedCardDraft[] = rawCards
      .map((c) => {
        const rec = c as Record<string, unknown>;
        return {
          front: String(rec.front || rec.question || rec.q || '').trim(),
          back: String(rec.back || rec.answer || rec.a || '').trim(),
          hint: rec.hint ? String(rec.hint).trim() : undefined,
        };
      })
      .filter((c) => c.front && c.back);

    if (flashcards.length === 0) {
      throw new Error('未能从资料中提取有效闪卡，请补充更多正文内容后重试。');
    }

    return {
      tags,
      flashcards,
      summary: String(obj.summary || `已生成 ${flashcards.length} 张问答闪卡并加入复习队列。`),
      usedProvider,
    };
  }

  if (format === 'checklist') {
    const rawSteps = Array.isArray(obj.steps)
      ? obj.steps
      : Array.isArray(obj.checklist)
        ? obj.checklist
        : Array.isArray(obj.items)
          ? obj.items
          : [];
    const checklist: ChecklistEntry[] = rawSteps
      .map((s) => {
        const rec = s as Record<string, unknown>;
        return {
          id: uid('ck'),
          text: String(rec.text || rec.title || rec.step || '').trim(),
          note: rec.note ? String(rec.note).trim() : undefined,
          done: false,
        };
      })
      .filter((s) => s.text);

    return { tags, checklist, usedProvider };
  }

  if (format === 'terms') {
    const rawTerms = Array.isArray(obj.terms)
      ? obj.terms
      : Array.isArray(obj.glossary)
        ? obj.glossary
        : [];
    const terms: TermEntry[] = rawTerms
      .map((t) => {
        const rec = t as Record<string, unknown>;
        return {
          term: String(rec.term || rec.name || '').trim(),
          subtitle: rec.subtitle ? String(rec.subtitle).trim() : undefined,
          definition: String(rec.definition || rec.meaning || '').trim(),
          example: rec.example ? String(rec.example).trim() : undefined,
        };
      })
      .filter((t) => t.term && t.definition);

    return { tags, terms, usedProvider };
  }

  return {
    tags,
    markdown: String(obj.markdown || rawText).trim(),
    usedProvider,
  };
}

/* ============================================================================
 * 4. Lightweight Local Offline Organizer (Preserves $$...$$ Display Math)
 * ========================================================================== */

async function runLocalOfflineOrganize(
  item: StudyItem,
  template: AITemplate
): Promise<AIOrganizeResult> {
  await new Promise((r) => setTimeout(r, 320));

  const displayMathBlocks: string[] = [];
  const rawWithoutDisplayMath = (item.rawContent || '').replace(/\$\$[\s\S]*?\$\$/g, (m) => {
    displayMathBlocks.push(m.trim());
    return '';
  });

  const sentences = rawWithoutDisplayMath
    .split(/[。\n！？!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  const p1 = sentences[0] || item.title;
  const p2 = sentences[1] || '可在「设置」免费选用 GitHub Models / 智谱 / Google AI Studio 或零成本「网页 AI 账号桥接」。';
  const p3 = sentences[2] || '将整理后的核心要点转化为复习闪卡，按遗忘曲线定期回顾。';

  const tags = item.tags.filter((t) => t !== '待整理').slice(0, 3);

  if (template.format === 'flashcards') {
    const cards: GeneratedCardDraft[] = [
      {
        front: `「${item.title}」最核心的主旨或结论是什么？`,
        back: displayMathBlocks[0] ? `${p1}\n\n${displayMathBlocks[0]}` : p1,
        hint: '先用自己的话复述关键点',
      },
      ...(sentences.length > 1
        ? [
            {
              front: `在「${item.title}」中，支撑上述结论的关键细节是什么？`,
              back: p2,
              hint: '关注原因、条件或步骤',
            },
          ]
        : []),
    ];
    return {
      tags,
      summary: `（本地离线基础拆解）已提炼 ${cards.length} 张闪卡。`,
      flashcards: cards,
      usedProvider: '本地基础整理',
    };
  }

  if (template.format === 'checklist') {
    const steps: ChecklistEntry[] = (sentences.length ? sentences.slice(0, 6) : [p1, p2]).map(
      (line) => ({
        id: uid('ck'),
        text: line.slice(0, 68),
        done: false,
      })
    );
    return { tags, checklist: steps, usedProvider: '本地基础整理' };
  }

  if (template.format === 'terms') {
    return {
      tags,
      terms: [
        {
          term: item.title.slice(0, 22),
          subtitle: '核心主题',
          definition: p1,
          example: sentences[1] || undefined,
        },
      ],
      usedProvider: '本地基础整理',
    };
  }

  const markdown = [
    `## 核心摘录`,
    `**${p1}**`,
    ...(displayMathBlocks.length ? ['', ...displayMathBlocks] : []),
    '',
    '### 分点梳理',
    ...(sentences.length > 1
      ? sentences.slice(1, 6).map((s) => `- ${s}`)
      : [`- ${p2}`, `- ${p3}`]),
    '',
    '> 提示：当前为本地基础整理模式。你也可以在「设置」切到 **免费网页 AI 桥接**（免 Key 用自己的 DeepSeek / 豆包 / ChatGPT 账号）或一键启用 **GitHub Models / 智谱 / Gemini 免费层**。',
  ].join('\n');

  return { tags, markdown, usedProvider: '本地基础整理' };
}

/* ============================================================================
 * 5. Contextual AI Tutor Q&A ("不懂随时问 AI")
 * ========================================================================== */

function buildStudyContextSummary(item: StudyItem, outputs: StudyOutput[]): string {
  const sections: string[] = [`【当前学习资料标题】\n${item.title}`];
  if (item.sourceUrl) {
    sections.push(`【来源链接】\n${item.sourceUrl}`);
  }
  if (item.rawContent.trim()) {
    sections.push(`【原始资料】\n${item.rawContent.trim().slice(0, 8000)}`);
  }
  const mdOut = outputs.find((o) => o.format === 'markdown' && o.markdown);
  if (mdOut?.markdown) {
    sections.push(`【已整理笔记】\n${mdOut.markdown.slice(0, 3000)}`);
  }
  return sections.join('\n\n');
}

export async function askItemQuestion(
  item: StudyItem,
  outputs: StudyOutput[],
  history: QAMessage[],
  question: string,
  settings: AISettings
): Promise<string> {
  if (settings.provider === 'demo' || settings.provider === 'bridge') {
    const copyPrompt = `${buildStudyContextSummary(item, outputs)}\n\n【我的疑问】\n${question}\n\n请用通俗清晰的方式结合资料解答，遇到数学公式请用 LaTeX（$...$ / $$...$$）。`;
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(copyPrompt).catch(() => {});
    }
    return `### 已帮你打包好「带资料上下文的提问」并复制到剪贴板！\n\n你可以直接粘贴到你已登录的免费网页 AI（**DeepSeek / 豆包 / Kimi / ChatGPT / Gemini**）零费用获取深度解答；或者前往顶部 **「设置」** 一键开启免费的 **GitHub Models / 智谱 / Google AI Studio** 接口，实现页内自动直出答案。`;
  }

  const systemPrompt =
    '你是 Folio（折页）的随身 AI 学习助教。请紧密结合用户当前正在阅读的学习资料回答他的疑问：讲解通俗直观、重点突出、一步步拆解难点；遇到数学公式、算法复杂度或科学符号时，使用规范 LaTeX（行内 $...$，独立公式 $$...$$）。尽量精炼，控制在 3~5 段内。';
  const contextText = buildStudyContextSummary(item, outputs);
  const recentHistory = history.slice(-6);

  if (settings.provider === 'gemini') {
    if (!settings.geminiApiKey.trim()) {
      throw new Error('请先在「设置」中填写你的 Gemini API Key。');
    }

    const ai = new GoogleGenAI({ apiKey: settings.geminiApiKey.trim() });
    const model = settings.geminiModel.trim() || 'gemini-4-hydrogen';

    const transcript = recentHistory
      .map((m) => `${m.role === 'user' ? '用户提问' : '助教回答'}：${m.content}`)
      .join('\n\n');

    const promptText = [
      contextText,
      transcript ? `【此前对话】\n${transcript}` : '',
      `【用户的新问题】\n${question}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const mediaBlocks = await buildGeminiMediaBlocks(item);
    const inputBlocks: Array<Record<string, unknown>> = [{ type: 'text', text: promptText }, ...mediaBlocks];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const interaction = await (ai.interactions as any).create({
      model,
      system_instruction: systemPrompt,
      input: inputBlocks,
    });

    const answer = String(interaction?.output_text ?? '').trim();
    if (!answer) throw new Error('Gemini 暂未返回解答，请稍后再试。');
    return answer;
  }

  if (!settings.openaiApiKey.trim()) {
    throw new Error('请先在「设置」中填写你的 API Key（支持 GitHub Models / 智谱免费预设）。');
  }

  const baseUrl = (settings.openaiBaseUrl.trim() || 'https://models.github.ai/inference').replace(
    /\/+$/,
    ''
  );
  const model = settings.openaiModel.trim() || 'openai/gpt-4o-mini';

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: `${systemPrompt}\n\n以下是用户的当前学习资料上下文：\n${contextText}` },
    ...recentHistory.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: question },
  ];

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.openaiApiKey.trim()}`,
    },
    body: JSON.stringify({ model, temperature: 0.4, messages }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`提问失败（HTTP ${response.status}）：${errText.slice(0, 160) || response.statusText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const answer = data.choices?.[0]?.message?.content?.trim() ?? '';
  if (!answer) throw new Error('模型返回为空，请重试。');
  return answer;
}

/* ============================================================================
 * 6. Cross-Library AI Study Coach ("AI 辅导家教")
 * ========================================================================== */

export interface AICoachRequest {
  items: StudyItem[];
  outputs: StudyOutput[];
  flashcards: Flashcard[];
  history: CoachMessage[];
  userPrompt: string;
  mode: CoachMode;
  scopedItemIds: string[];
  settings: AISettings;
}

const COACH_MODE_PROMPTS: Record<CoachMode, string> = {
  socratic:
    '你现在扮演【苏格拉底启发式家教】：不要直接长篇灌输答案，而是先肯定用户的思考切入点，再通过 1~2 个精准、递进的引导问题帮他自己悟出原理；涉及公式时使用优雅的 LaTeX。',
  feynman:
    '你现在扮演【费曼抽查官】：如果用户向你发起抽查，请选定一个关键概念让他用大白话讲给你听；如果用户发来了自己的复述，请给出【掌握度评分（满分 10 分）】、【讲得好的亮点】、【模糊或遗漏的漏洞】以及【一句话精准补漏】。',
  exam:
    '你现在扮演【严格但耐心的综合考官】：擅长结合用户多份学习资料出跨章节应用题或公式推导题；如果用户提交了答案，请逐条批改、指出扣分点，并给出规范参考解答（数学公式使用 LaTeX）。',
};

function buildLibraryDigest(
  items: StudyItem[],
  outputs: StudyOutput[],
  flashcards: Flashcard[],
  scopedItemIds: string[]
): string {
  const scoped =
    scopedItemIds.length > 0
      ? items.filter((i) => scopedItemIds.includes(i.id))
      : items;

  const now = Date.now();
  const dueCards = flashcards.filter((c) => c.nextReviewAt <= now);
  const inboxItems = items.filter((i) => i.status === 'inbox');

  const lines: string[] = [
    `【学习库全局诊断】总资料 ${items.length} 份（待整理 ${inboxItems.length} 份），总闪卡 ${flashcards.length} 张（当前到期 ${dueCards.length} 张）。`,
    '',
    '【本次辅导涵盖的资料】',
  ];

  for (const item of scoped.slice(0, 8)) {
    const itemOut = outputs.find((o) => o.itemId === item.id && o.markdown);
    const snippet = (itemOut?.markdown || item.rawContent || '').slice(0, 420);
    lines.push(`- 《${item.title}》 [${item.status === 'organized' ? '已整理' : '待整理'}] 标签：${item.tags.join('、')}`);
    if (snippet) lines.push(`  摘要：${snippet.replace(/\n+/g, ' ')}`);
  }

  return lines.join('\n');
}

export async function runAICoach(req: AICoachRequest): Promise<string> {
  const digest = buildLibraryDigest(req.items, req.outputs, req.flashcards, req.scopedItemIds);

  if (req.settings.provider === 'demo' || req.settings.provider === 'bridge') {
    const bridgePrompt = `${COACH_MODE_PROMPTS[req.mode]}\n\n${digest}\n\n【学生请求】\n${req.userPrompt}`;
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(bridgePrompt).catch(() => {});
    }
    return `### 已帮你把「知识库摘要 + 家教指令」打包复制到剪贴板！\n\n你可以直接粘贴到自己的免费网页 AI（**DeepSeek / 豆包 / Kimi / ChatGPT / Gemini**）零费用开聊；或者在顶部 **「设置」** 一键填入免费的 **GitHub Models / 智谱 / Google AI Studio** 密钥，即可在 Folio 内无缝自动对话。`;
  }

  const systemPrompt = `你是 Folio（折页）的私人 AI 辅导家教。${COACH_MODE_PROMPTS[req.mode]}\n排版要求：使用清晰优雅的中文 Markdown，凡涉及数学公式、复杂度与科学符号，均使用标准 LaTeX（行内 $...$，居中公式 $$...$$）。`;
  const recentHistory = req.history.slice(-8);

  if (req.settings.provider === 'gemini') {
    if (!req.settings.geminiApiKey.trim()) {
      throw new Error('请先在「设置」中填写你的 Gemini API Key。');
    }
    const ai = new GoogleGenAI({ apiKey: req.settings.geminiApiKey.trim() });
    const model = req.settings.geminiModel.trim() || 'gemini-4-hydrogen';

    const transcript = recentHistory
      .map((m) => `${m.role === 'user' ? '学生' : '家教'}：${m.content}`)
      .join('\n\n');

    const promptText = [digest, transcript ? `【历史对话】\n${transcript}` : '', `【学生最新发言】\n${req.userPrompt}`]
      .filter(Boolean)
      .join('\n\n');

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const interaction = await (ai.interactions as any).create({
      model,
      system_instruction: systemPrompt,
      input: [{ type: 'text', text: promptText }],
    });

    const reply = String(interaction?.output_text ?? '').trim();
    if (!reply) throw new Error('Gemini 家教返回为空，请稍后重试。');
    return reply;
  }

  if (!req.settings.openaiApiKey.trim()) {
    throw new Error('请先在「设置」中填写你的 API Key（支持 GitHub Models / 智谱等免费预设）。');
  }
  const baseUrl = (req.settings.openaiBaseUrl.trim() || 'https://models.github.ai/inference').replace(
    /\/+$/,
    ''
  );
  const model = req.settings.openaiModel.trim() || 'openai/gpt-4o-mini';

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: `${systemPrompt}\n\n${digest}` },
    ...recentHistory.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: req.userPrompt },
  ];

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${req.settings.openaiApiKey.trim()}`,
    },
    body: JSON.stringify({ model, temperature: 0.45, messages }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`家教请求失败（HTTP ${response.status}）：${errText.slice(0, 160) || response.statusText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const reply = data.choices?.[0]?.message?.content?.trim() ?? '';
  if (!reply) throw new Error('家教返回为空，请重试。');
  return reply;
}
