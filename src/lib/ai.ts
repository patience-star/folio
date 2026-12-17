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
import { dataUrlToBase64 } from './media';
import { uid } from './db';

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

export async function organizeWithAI(
  item: StudyItem,
  template: AITemplate,
  settings: AISettings
): Promise<AIOrganizeResult> {
  if (settings.provider === 'demo') {
    return runLocalOfflineOrganize(item, template);
  }

  if (settings.provider === 'gemini') {
    if (!settings.geminiApiKey.trim()) {
      throw new Error('请先在「设置」中填写你的 Gemini API Key，或切换为离线基础整理。');
    }
    return runGeminiOrganize(item, template, settings);
  }

  if (!settings.openaiApiKey.trim()) {
    throw new Error('请先在「设置」中填写你的 OpenAI 兼容 API Key，或切换为离线基础整理。');
  }
  return runOpenAICompatibleOrganize(item, template, settings);
}

/* ============================================================================
 * 1. Gemini Interactions API (@google/genai >= 3.x)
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
    parts.push(`资料内容：\n${item.rawContent.trim()}`);
  } else if (item.sourceType === 'image') {
    parts.push('请直接识别并理解附带的图片内容（例如书页、课件或截图），然后按模板要求整理。');
  } else if (item.sourceType === 'pdf') {
    parts.push('请直接阅读附带的 PDF 文档，然后按模板要求整理。');
  }

  return parts.join('\n\n');
}

async function runGeminiOrganize(
  item: StudyItem,
  template: AITemplate,
  settings: AISettings
): Promise<AIOrganizeResult> {
  const ai = new GoogleGenAI({ apiKey: settings.geminiApiKey.trim() });
  const model = settings.geminiModel.trim() || 'gemini-4-hydrogen';

  const inputBlocks: Array<Record<string, unknown>> = [
    { type: 'text', text: buildInstructionPrompt(item, template) },
  ];

  if (item.sourceType === 'image' && item.mediaDataUrl) {
    inputBlocks.push({
      type: 'image',
      mime_type: item.mediaMimeType || 'image/jpeg',
      data: dataUrlToBase64(item.mediaDataUrl),
    });
  } else if (item.sourceType === 'pdf' && item.mediaDataUrl) {
    inputBlocks.push({
      type: 'document',
      mime_type: 'application/pdf',
      data: dataUrlToBase64(item.mediaDataUrl),
    });
  }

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
 * 2. OpenAI-Compatible API (OpenAI / DeepSeek / Qwen / OpenRouter / Ollama)
 * ========================================================================== */

async function runOpenAICompatibleOrganize(
  item: StudyItem,
  template: AITemplate,
  settings: AISettings
): Promise<AIOrganizeResult> {
  const baseUrl = (settings.openaiBaseUrl.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = settings.openaiModel.trim() || 'gpt-4o-mini';

  const userContent: Array<Record<string, unknown>> = [
    { type: 'text', text: buildInstructionPrompt(item, template) },
  ];

  if (item.sourceType === 'image' && item.mediaDataUrl) {
    userContent.push({
      type: 'image_url',
      image_url: { url: item.mediaDataUrl },
    });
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
    const rawCards = Array.isArray(obj.cards) ? obj.cards : [];
    const flashcards: GeneratedCardDraft[] = rawCards
      .map((c) => {
        const rec = c as Record<string, unknown>;
        return {
          front: String(rec.front || '').trim(),
          back: String(rec.back || '').trim(),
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
    const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
    const checklist: ChecklistEntry[] = rawSteps
      .map((s) => {
        const rec = s as Record<string, unknown>;
        return {
          id: uid('ck'),
          text: String(rec.text || '').trim(),
          note: rec.note ? String(rec.note).trim() : undefined,
          done: false,
        };
      })
      .filter((s) => s.text);

    return { tags, checklist, usedProvider };
  }

  if (format === 'terms') {
    const rawTerms = Array.isArray(obj.terms) ? obj.terms : [];
    const terms: TermEntry[] = rawTerms
      .map((t) => {
        const rec = t as Record<string, unknown>;
        return {
          term: String(rec.term || '').trim(),
          subtitle: rec.subtitle ? String(rec.subtitle).trim() : undefined,
          definition: String(rec.definition || '').trim(),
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
 * 4. Lightweight Local Offline Organizer (Zero Hardcoded Demo Data)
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
  const p2 = sentences[1] || '在「设置」中填入 Gemini 或 OpenAI 兼容 API Key，即可启用真实多模态深度整理。';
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
      summary: `（本地离线基础拆解）已提炼 ${cards.length} 张闪卡。接入 API Key 后可深度解析任意长文、图片与 PDF。`,
      flashcards: cards,
      usedProvider: '本地基础整理',
    };
  }

  if (template.format === 'checklist') {
    const steps: ChecklistEntry[] = (sentences.length ? sentences.slice(0, 5) : [p1, p2]).map(
      (line) => ({
        id: uid('ck'),
        text: line.slice(0, 64),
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
    '> 提示：当前未配置大模型 API Key，以上为本地基础整理结果。前往「设置」填入 Gemini 或 OpenAI 兼容密钥，即可解锁真实 AI 深度改写与图片/PDF 识别。',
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
    sections.push(`【原始资料】\n${item.rawContent.trim().slice(0, 6000)}`);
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
  if (settings.provider === 'demo') {
    await new Promise((r) => setTimeout(r, 260));
    return `你正在围绕《${item.title}》提问：「${question}」。\n\n当前尚未配置大模型 API Key，因此仅处于本地离线状态。前往顶部 **「设置」** 填入你的 **Gemini** 或 **OpenAI 兼容（如 DeepSeek / 通义千问）** API Key 后，AI 助教会立刻结合这份资料的正文、图片与 PDF 为你深度解答并推导公式。`;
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

    const inputBlocks: Array<Record<string, unknown>> = [{ type: 'text', text: promptText }];
    if (item.sourceType === 'image' && item.mediaDataUrl) {
      inputBlocks.push({
        type: 'image',
        mime_type: item.mediaMimeType || 'image/jpeg',
        data: dataUrlToBase64(item.mediaDataUrl),
      });
    } else if (item.sourceType === 'pdf' && item.mediaDataUrl) {
      inputBlocks.push({
        type: 'document',
        mime_type: 'application/pdf',
        data: dataUrlToBase64(item.mediaDataUrl),
      });
    }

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
    throw new Error('请先在「设置」中填写你的 OpenAI 兼容 API Key。');
  }

  const baseUrl = (settings.openaiBaseUrl.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = settings.openaiModel.trim() || 'gpt-4o-mini';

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
  if (req.settings.provider === 'demo') {
    await new Promise((r) => setTimeout(r, 260));
    const dueCount = req.flashcards.filter((c) => c.nextReviewAt <= Date.now()).length;
    const inboxCount = req.items.filter((i) => i.status === 'inbox').length;
    if (req.items.length === 0) {
      return `你的知识库目前是全新的空状态！\n\n1. 先点右上角 **「+ 收集」** 存入你的第一份学习资料（文字、链接、书页照片或 PDF）。\n2. 在 **「设置」** 填入你的 Gemini 或 OpenAI 兼容 API Key，即可开启完整的跨资料串联、苏格拉底引导与费曼抽查。`;
    }
    return `## 本地学习概览\n\n当前知识库共有 **${req.items.length} 份资料**（其中 **${inboxCount} 份待整理**），到期复习闪卡 **${dueCount} 张**。\n\n> 当前尚未配置大模型 API Key。前往顶部 **「设置」** 填入你的 Gemini 或 OpenAI 兼容密钥后，AI 辅导家教将读取你的全部真实笔记，为你制定个性排期、跨资料串联并进行一对一追问批改。`;
  }

  const systemPrompt = `你是 Folio（折页）的私人 AI 辅导家教。${COACH_MODE_PROMPTS[req.mode]}\n排版要求：使用清晰优雅的中文 Markdown，凡涉及数学公式、复杂度与科学符号，均使用标准 LaTeX（行内 $...$，居中公式 $$...$$）。`;
  const digest = buildLibraryDigest(req.items, req.outputs, req.flashcards, req.scopedItemIds);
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
    throw new Error('请先在「设置」中填写你的 OpenAI 兼容 API Key。');
  }
  const baseUrl = (req.settings.openaiBaseUrl.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = req.settings.openaiModel.trim() || 'gpt-4o-mini';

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
