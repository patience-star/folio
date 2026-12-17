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
    return runDemoOrganize(item, template);
  }

  if (settings.provider === 'gemini') {
    if (!settings.geminiApiKey.trim()) {
      throw new Error('请先在「设置」中填写你的 Gemini API Key，或切换回免 Key 演示模式。');
    }
    return runGeminiOrganize(item, template, settings);
  }

  if (!settings.openaiApiKey.trim()) {
    throw new Error('请先在「设置」中填写你的 OpenAI 兼容 API Key，或切换回免 Key 演示模式。');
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
            '你是 Folio（折页）的极简学习整理助手。请严格按照要求仅输出合法 JSON，不要附带任何 Markdown 代码块以外的解释文字。',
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
    // Strip markdown fences if present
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
 * 4. Zero-Key Curated Demo Mode Simulator
 * ========================================================================== */

async function runDemoOrganize(
  item: StudyItem,
  template: AITemplate
): Promise<AIOrganizeResult> {
  // Brief natural delay so users feel the AI processing interaction
  await new Promise((r) => setTimeout(r, 650));

  const isTransformerDemo =
    item.id === 'demo-item-3' || /transformer|attention|自注意力/i.test(item.title + item.rawContent);

  if (isTransformerDemo) {
    return buildTransformerDemoResult(template);
  }

  const sentences = (item.rawContent || item.title)
    .split(/[。\n！？!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const keyPoint1 = sentences[0] || item.title;
  const keyPoint2 = sentences[1] || '拆解核心概念与上下游逻辑关系，避免孤立记忆。';
  const keyPoint3 = sentences[2] || '将结论转化为可复盘的问题或实操动作，才能避免收藏吃灰。';
  const tags = item.tags.filter((t) => t !== '待整理').slice(0, 3);
  if (tags.length === 0) tags.push('演示整理', '知识卡片');

  if (template.format === 'flashcards') {
    return {
      tags,
      summary: '（演示模式）已为你提炼 3 张复习闪卡并自动加入每日队列。配置 API Key 后即可深度解析任意图片、PDF 与长文。',
      flashcards: [
        {
          front: `关于「${item.title}」，最核心的一句话结论是什么？`,
          back: keyPoint1,
          hint: '先用自己的话复述主旨',
        },
        {
          front: `在「${item.title}」中，支撑核心观点的关键机制或细节是什么？`,
          back: keyPoint2,
          hint: '关注因果或组成要素',
        },
        {
          front: `如果要在明天的学习或实践中用上「${item.title}」，第一步该怎么做？`,
          back: keyPoint3,
          hint: '结合具体使用场景',
        },
      ],
      usedProvider: '免 Key 演示模式',
    };
  }

  if (template.format === 'checklist') {
    return {
      tags,
      checklist: [
        { id: uid('ck'), text: `明确「${item.title}」的核心目标与适用场景`, note: keyPoint1, done: false },
        { id: uid('ck'), text: '提取 2~3 个关键概念并写下自己的理解', note: keyPoint2, done: false },
        { id: uid('ck'), text: '对照实操或习题完成一次独立复现', note: keyPoint3, done: false },
        { id: uid('ck'), text: '在 Folio 中生成闪卡并完成次日首次复习', note: '配置 Gemini/OpenAI Key 后可自动深度拆解', done: false },
      ],
      usedProvider: '免 Key 演示模式',
    };
  }

  if (template.format === 'terms') {
    return {
      tags,
      terms: [
        {
          term: item.title.slice(0, 18),
          subtitle: '核心主题 · Core Topic',
          definition: keyPoint1,
          example: '当前为免 Key 演示提取结果；在「设置」填入 API Key 后可精准识别图片与 PDF 中的专业术语。',
        },
        {
          term: '关键机制',
          subtitle: 'Key Mechanism',
          definition: keyPoint2,
          example: keyPoint3,
        },
      ],
      usedProvider: '免 Key 演示模式',
    };
  }

  const isFeynman = template.id === 'tpl-feynman' || /费曼|白话/.test(template.name);
  const markdown = isFeynman
    ? `### 一句大白话类比\n把 **${item.title}** 想象成「给大脑建索引目录」：与其把整堆资料原封不动塞进仓库，不如先贴好清晰标签，等需要时一秒就能抽出来。\n\n### 拆开来看其实就三件事\n- **核心要点**：${keyPoint1}\n- **底层逻辑**：${keyPoint2}\n- **怎么落地**：${keyPoint3}\n\n### 新手避坑提醒\n> 当前处于「免 Key 演示模式」。在底部 **设置** 中填入你的 Gemini 或 OpenAI 兼容 Key 后，AI 会真正精读你的文字、拍照书页、截图和 PDF 并按模板深度改写！`
    : `### 一句话核心结论\n**${keyPoint1}**\n\n### 结构化要点\n- **核心内容**：${keyPoint2}\n- **实践延伸**：${keyPoint3}\n- **当前模板**：${template.name}\n\n> 💡 提示：这是「免 Key 演示模式」生成的示例结构。在 **设置** 中接入 Gemini 或 OpenAI 兼容 API Key 后，即可启用真实多模态 AI 深度整理。`;

  return { tags, markdown, usedProvider: '免 Key 演示模式' };
}

function buildTransformerDemoResult(template: AITemplate): AIOrganizeResult {
  const tags = ['AI', 'Transformer', '深度学习'];

  if (template.format === 'flashcards') {
    return {
      tags,
      summary: '已从自注意力机制摘录中提炼 3 张含 LaTeX 公式的考点闪卡，并加入今日复习。',
      flashcards: [
        {
          front: 'Transformer 为什么要在缩放点积注意力中除以 $\\sqrt{d_k}$？',
          back: '当特征维度 $d_k$ 较大时，点积 $q \\cdot k$ 的方差会线性放大至 $d_k$，使 $\\operatorname{softmax}$ 进入极窄饱和区、梯度趋近于 $0$。除以 $\\sqrt{d_k}$ 可将方差稳定回 $1$，保证反向传播梯度健康。',
          hint: '关键词：方差放大、$\\operatorname{softmax}$ 饱和、梯度消失',
        },
        {
          front: '写出缩放点积自注意力公式，并说明 $Q, K, V$ 的分工。',
          back: '$$\\operatorname{Attention}(Q, K, V) = \\operatorname{softmax}\\!\\left(\\frac{Q K^{\\top}}{\\sqrt{d_k}}\\right) V$$\n其中 $Q$（Query）代表检索意图，$K$（Key）代表匹配索引，$V$（Value）承载实际语义内容。',
          hint: '类比图书馆检索：查询词 / 索引标签 / 书籍正文',
        },
        {
          front: '相比循环网络（RNN），多头自注意力在路径长度与并行性上有什么本质优势？',
          back: '任意两个位置之间的信号传递路径长度恒为 $\\mathcal{O}(1)$（RNN 为 $\\mathcal{O}(n)$），天然擅长长距离依赖，且摆脱时间步串行限制，可充分释放 GPU 矩阵并行算力。',
          hint: '对比路径长度 $\\mathcal{O}(1)$ vs $\\mathcal{O}(n)$',
        },
      ],
      usedProvider: '免 Key 演示模式',
    };
  }

  if (template.format === 'checklist') {
    return {
      tags,
      checklist: [
        { id: uid('ck'), text: '手写推导 $Q, K, V$ 三个线性投影矩阵的维度变换', note: '从 $(n, d_{\\text{model}})$ 映射至多头 $(h, n, d_k)$，其中 $d_k = d_{\\text{model}} / h$', done: false },
        { id: uid('ck'), text: '验证缩放因子 $1/\\sqrt{d_k}$ 对 $\\operatorname{softmax}$ 梯度分布的影响', note: '对比 $d_k = 64$ 时未缩放与缩放后的注意力权重熵值', done: false },
        { id: uid('ck'), text: '区分 Encoder 双向注意力与 Decoder 因果掩码（Causal Mask）', note: '预测下一词元时将上三角未来位置置为 $-\\infty$', done: false },
        { id: uid('ck'), text: '在 Folio 复习页完成 3 张自注意力考点卡片自测', note: '合上笔记能独立写出核心公式与 $Q/K/V$ 含义即算过关', done: false },
      ],
      usedProvider: '免 Key 演示模式',
    };
  }

  if (template.format === 'terms') {
    return {
      tags,
      terms: [
        {
          term: 'Scaled Dot-Product Attention',
          subtitle: '$\\operatorname{softmax}(QK^{\\top}/\\sqrt{d_k})V$',
          definition: '让序列中的每个词元直接与全部位置计算相关性权重，再对语义向量 $V$ 加权汇总。',
          example: '理解「苹果发布新款手机，它卖得很火」时，自注意力会把「它」的高权重直接连向「手机」。',
        },
        {
          term: 'Multi-Head Attention',
          subtitle: '$\\operatorname{Concat}(\\text{head}_1, \\dots, \\text{head}_h) W^O$',
          definition: '并行运行 $h$ 组独立的注意力投影子空间，让模型同时捕捉语法结构、指代关系与全局语义。',
          example: '在 $d_{\\text{model}} = 512$、$h = 8$ 时，每个注意力头专注一个 $d_k = 64$ 的子空间。',
        },
        {
          term: 'Positional Encoding',
          subtitle: '位置编码 · $\\sin / \\cos$',
          definition: '因自注意力对词序置换不变，需向输入向量注入正弦或旋转位置信息以恢复先后次序。',
          example: '没有位置编码时，「猫追狗」与「狗追猫」在自注意力眼里完全等价。',
        },
      ],
      usedProvider: '免 Key 演示模式',
    };
  }

  const isFeynman = template.id === 'tpl-feynman' || /费曼|白话/.test(template.name);
  const markdown = isFeynman
    ? `## 一个秒懂的生活类比\n想象你在一场圆桌讨论里听大家发言：**自注意力机制（Self-Attention）** 就像每个词手里都拿着三张卡：\n- **$Q$（需求卡 / Query）**：我现在想听懂什么信息？\n- **$K$（名片卡 / Key）**：我身上贴着什么检索标签？\n- **$V$（干货卡 / Value）**：我实际携带的语义内容是什么？\n\n$$\n\\operatorname{Attention}(Q, K, V) = \\operatorname{softmax}\\!\\left(\\frac{Q K^{\\top}}{\\sqrt{d_k}}\\right) V\n$$\n\n每当轮到你整理思路，你把自己的 $Q$ 和全场所有人的 $K$ 做点积匹配：最对口的人分给 $80\\%$ 注意力，不相关的只给 $5\\%$，最后按权重把大家的 $V$ 融合成你此刻的理解。\n\n### 为什么比传统 RNN 强得多？\n- 老式 RNN 像传话游戏，信号从第 $1$ 步传到第 $n$ 步需要 $\\mathcal{O}(n)$ 步，既无法并行又容易忘掉开头；\n- Transformer 让序列任意两点以 $\\mathcal{O}(1)$ 路径直连，既能全面释放 GPU 并行算力，又能瞬间呼应长文首尾。\n\n> **常见误区纠正**：$Q, K, V$ 并不是人工标好的固定标签，而是同一个输入向量 $X$ 分别乘以三组可学习投影矩阵 $W^Q, W^K, W^V$ 在训练中自动演化出来的。`
    : `## 核心定理与公式\n**Transformer 用可全并行的自注意力机制取代了串行 RNN，使序列中任意两个位置的依赖路径缩短至常数级 $\\mathcal{O}(1)$。**\n\n$$\n\\operatorname{Attention}(Q, K, V) = \\operatorname{softmax}\\!\\left(\\frac{Q K^{\\top}}{\\sqrt{d_k}}\\right) V\n$$\n\n### 结构化要点\n- **三元组分工**：$Q = XW^Q$ 发起检索意图，$K = XW^K$ 提供索引特征，$V = XW^V$ 承载被聚合的语义内容。\n- **缩放因子 $\\frac{1}{\\sqrt{d_k}}$**：当向量维度 $d_k$ 增大时，点积方差按 $d_k$ 增长；除以 $\\sqrt{d_k}$ 可防止 $\\operatorname{softmax}$ 饱和导致梯度消失。\n- **多头投影（Multi-Head）**：并行运行 $h$ 组子空间注意力并将结果拼接为 $\\operatorname{Concat}(\\text{head}_1, \\dots, \\text{head}_h)W^O$，同时建模语法、指代与语义。\n\n> **深层洞察**：纯自注意力具有置换等变性（不感知先后顺序），因此必须配合位置编码（如正弦编码或 RoPE）才能完整刻画序列结构。`;

  return { tags, markdown, usedProvider: '免 Key 演示模式' };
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
    return runDemoQA(item, question);
  }

  const systemPrompt =
    '你是 Folio（折页）的随身 AI 学习助教。请紧密结合用户当前正在阅读的学习资料回答他的疑问：讲解通俗直观、重点突出、一步步拆解难点；遇到数学公式、算法复杂度或科学符号时，使用规范 LaTeX（行内 $...$，独立公式 $$...$$）。尽量精炼，控制在 3~5 段内。';
  const contextText = buildStudyContextSummary(item, outputs);
  const recentHistory = history.slice(-6);

  if (settings.provider === 'gemini') {
    if (!settings.geminiApiKey.trim()) {
      throw new Error('请先在「设置」中填写你的 Gemini API Key，或切换回免 Key 演示模式。');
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
    throw new Error('请先在「设置」中填写你的 OpenAI 兼容 API Key，或切换回免 Key 演示模式。');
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

async function runDemoQA(item: StudyItem, question: string): Promise<string> {
  await new Promise((r) => setTimeout(r, 550));
  const q = question.toLowerCase();
  const text = `${item.title} ${item.rawContent}`;
  const isTransformer = /transformer|attention|自注意力/i.test(text);
  const isMemory = /遗忘|回忆|间隔|sm-2/i.test(text);

  if (/考考|测验|出.*题|quiz/.test(q)) {
    if (isTransformer) {
      return `### 随堂小测验\n\n假设你把缩放点积注意力中的 $\\frac{1}{\\sqrt{d_k}}$ 删掉，并且把隐藏层维度从 $d_k = 16$ 扩大到 $d_k = 1024$。请问在反向传播训练时，**最先会出现什么异常现象？为什么？**\n\n> 先在心里想 10 秒再回复我你的答案；也可以点下方「存为复习闪卡」以后反复自测！`;
    }
    if (isMemory) {
      return `### 随堂小测验\n\n小明为了准备期末考试，把同一章重点用荧光笔反复读了 $5$ 遍，感觉非常眼熟；小红只读了 $1$ 遍，然后合上书用 $3$ 分钟默写核心框架。一周后谁的留存率更高？用公式 $R(t) = e^{-t/S}$ 里的哪个参数解释？\n\n> 提示：思考「被动眼熟」与「主动提取」对稳定性 $S$ 的影响。`;
    }
    return `### 随堂小测验\n\n如果不看「${item.title}」的原文，你能用 **不超过两句话** 向一位完全没接触过这个主题的朋友讲清楚它最核心解决的问题是什么吗？\n\n> 试着直接打字回答我，或者在「设置」填入自己的 API Key 解锁深度追问。`;
  }

  if (/公式|推导|为什么|d_k|softmax|r\(t\)|数学/.test(q)) {
    if (isTransformer) {
      return `### 一步步拆解 $\\frac{1}{\\sqrt{d_k}}$ 的推导\n\n假设查询向量 $q$ 和键向量 $k$ 的每个分量都独立同分布，满足均值为 $0$、方差为 $1$，那么它们的点积：\n\n$$\nq \\cdot k = \\sum_{i=1}^{d_k} q_i k_i\n$$\n\n- **期望**：$\\mathbb{E}[q \\cdot k] = 0$\n- **方差**：$\\operatorname{Var}(q \\cdot k) = \\sum_{i=1}^{d_k} \\operatorname{Var}(q_i k_i) = d_k$\n\n因此随着 $d_k$ 增大，点积标准差会膨胀到 $\\sqrt{d_k}$，导致 $\\operatorname{softmax}$ 输出逼近 $0$ 或 $1$，导数趋近于 $0$（梯度消失）。把它除以 $\\sqrt{d_k}$ 后，方差重新回到 $1$，训练瞬间稳定。`;
    }
    if (isMemory) {
      return `### 拆解遗忘曲线公式 $R(t) = e^{-t / S}$\n\n- **$R(t) \\in (0, 1]$**：经过时间 $t$ 后，你还能成功回忆起这条知识的概率。\n- **$S > 0$（稳定性）**：代表记忆的「抗遗忘能力」。每经历一次成功的**主动回忆**，$S$ 就会显著变大。\n\n例如：若 $S_1 = 2$ 天，过 $2$ 天后留存率降到 $e^{-1} \\approx 36.8\\%$；当你及时复习一次把稳定性提升到 $S_2 = 10$ 天后，同样过 $2$ 天留存率高达 $e^{-0.2} \\approx 81.9\\%$！`;
    }
  }

  if (/例子|类比|通俗|白话|怎么理解/.test(q)) {
    if (isTransformer) {
      return `### 用「图书馆查资料」秒懂自注意力\n\n- **$Q$（Query）**：你走进图书馆时心里带着的问题，比如「深度学习优化器」。\n- **$K$（Key）**：每本书书脊上的目录标签。\n- **$V$（Value）**：每本书翻开后的真正正文内容。\n\n自注意力做的事情就是拿你的问题 $Q$ 扫一遍所有书脊 $K$，给最相关的书打高分（经 $\\operatorname{softmax}$ 归一化成百分比），最后按分数加权汇总书里的干货 $V$。`;
    }
    if (isMemory) {
      return `### 用「森林里踩小路」理解主动回忆\n\n- **反复划重点**：像坐观光车沿着柏油路看风景，看似轻松，但你并没有在森林里开辟属于自己的路。\n- **主动回忆**：像合上地图自己找路走出森林，虽然第一次很费劲，但每走一次，草丛里的路径就被踩得更宽更清晰——这就是大脑强化提取通道的过程。`;
    }
  }

  return `### 关于你的提问：「${question}」\n\n结合《${item.title}》，可以抓住这条主线来理解：\n\n- **核心抓手**：先明确这段内容想解决的矛盾是什么，再去看它提出的机制或公式。\n- **防遗忘小动作**：如果这段解释正好解开了你的疑惑，直接点下方 **「存为复习闪卡」**，系统会自动把它送进你的 SM-2 每日复习队列。\n\n> 💡 当前为「免 Key 演示模式」。在右上角 **设置与模板** 填入你的 Gemini 或 OpenAI 兼容 Key 后，AI 助教会针对你的任意追问、拍照书页和 PDF 给出深度定制解答。`;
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
    return runDemoCoach(req);
  }

  const systemPrompt = `你是 Folio（折页）的私人 AI 辅导家教。${COACH_MODE_PROMPTS[req.mode]}\n排版要求：使用清晰优雅的中文 Markdown，凡涉及数学公式、复杂度与科学符号，均使用标准 LaTeX（行内 $...$，居中公式 $$...$$）。`;
  const digest = buildLibraryDigest(req.items, req.outputs, req.flashcards, req.scopedItemIds);
  const recentHistory = req.history.slice(-8);

  if (req.settings.provider === 'gemini') {
    if (!req.settings.geminiApiKey.trim()) {
      throw new Error('请先在「设置」中填写你的 Gemini API Key，或切换回免 Key 演示模式。');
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
    throw new Error('请先在「设置」中填写你的 OpenAI 兼容 API Key，或切换回免 Key 演示模式。');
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

async function runDemoCoach(req: AICoachRequest): Promise<string> {
  await new Promise((r) => setTimeout(r, 650));
  const p = req.userPrompt;
  const now = Date.now();
  const dueCount = req.flashcards.filter((c) => c.nextReviewAt <= now).length;
  const inboxItems = req.items.filter((i) => i.status === 'inbox');
  const scoped =
    req.scopedItemIds.length > 0
      ? req.items.filter((i) => req.scopedItemIds.includes(i.id))
      : req.items;
  const titleList = scoped.slice(0, 3).map((i) => `《${i.title}》`).join('、') || '你的学习资料';

  if (/计划|排期|诊断/.test(p)) {
    const inboxHint =
      inboxItems.length > 0
        ? `当前还有 **${inboxItems.length} 份待整理资料**（如《${inboxItems[0].title}》），建议优先用「精华笔记 + 复习闪卡」消化。`
        : '所有资料均已完成初步整理，非常干净！';

    return `## 今日 25 分钟高效学习路线\n\n我刚刚扫描了你的知识库（共 **${req.items.length} 份资料**，**${dueCount} 张到期闪卡**）：${inboxHint}\n\n1. **前 5 分钟 · 抢救临界遗忘**：先去顶部「复习」页清空当前到期的 **${dueCount} 张闪卡**，趁记忆曲线 $R(t) = e^{-t/S}$ 还没跌破临界点加固稳定性 $S$。\n2. **中间 12 分钟 · 攻克核心难点**：打开 ${inboxItems[0] ? `《${inboxItems[0].title}》` : titleList}，尝试合上笔记自己推导一遍核心公式，遇到卡壳直接在右侧用「问 AI」追问。\n3. **最后 8 分钟 · 费曼复述验收**：切回这里，把模式选为 **「费曼抽查官」**，用 3 句话讲给我听你今天最关键的收获，我来帮你挑漏洞并生成错题闪卡。\n\n> 准备好了吗？告诉我你打算先从哪一步开始，或者直接让我现在出题抽查！`;
  }

  if (/串联|跨资料|心智模型/.test(p)) {
    return `## 跨资料知识串联：从「人脑记忆」到「Transformer 注意力」\n\n把你知识库里的 ${titleList} 放在一起看，其实藏着一条非常优美的共同底层逻辑——**「高信噪比的信息检索与权重分配」**：\n\n$$\n\\text{人脑记忆留存：} R(t) = e^{-t/S} \\quad\\longleftrightarrow\\quad \\text{模型动态检索：} \\operatorname{Attention}(Q,K,V) = \\operatorname{softmax}\\!\\left(\\frac{QK^{\\top}}{\\sqrt{d_k}}\\right)V\n$$\n\n- **为什么都会「吃灰 / 遗忘」？** 信息如果只做被动堆叠（反复划重点，或 RNN 盲目压缩进单一隐藏态），检索路径就会衰减失效。\n- **共同解法**：人脑靠 **主动回忆（用问题 $Q$ 去提取记忆内容 $V$）** 强化连接；Transformer 靠 **自注意力直接用 $Q$ 对齐全部 $K$**，把路径长度从 $\\mathcal{O}(n)$ 压缩到 $\\mathcal{O}(1)$。\n- **落到工程体验**：PWA 的「本地优先 + 离线秒开」本质也是把你每天提取知识的摩擦成本降到最低。\n\n> **苏格拉底追问**：照这个类比，你觉得我们在复习闪卡时写下的「问题正面（Front）」，更像自注意力里的 $Q$、$K$ 还是 $V$？为什么？`;
  }

  if (req.mode === 'feynman' && /抽查|大白话|讲给你听/.test(p)) {
    return `## 费曼口头抽查 · 第一关\n\n假设我现在是一名完全没学过深度学习的文科朋友，请你用 **3~4 句完全不带拗口行话的大白话**，回答我下面这个问题：\n\n> **「Transformer 里的自注意力机制，为什么偏偏要分成 $Q$、$K$、$V$ 三份，而且算完点积还要除以一个 $\\sqrt{d_k}$？」**\n\n直接在下方输入框把你的讲解发给我，我会像真人家教一样给你打分（满分 $10$ 分）、指出讲得最传神的地方以及隐藏的逻辑漏洞！`;
  }

  if (req.mode === 'exam' && /出.*题|测验|考考/.test(p)) {
    return `## 综合应用与推导测验\n\n请不看原资料，尝试回答下面两问（可直接把思路发在输入框里，我来逐条批改）：\n\n1. **公式与直觉题**：已知缩放点积注意力公式为 $\\operatorname{softmax}(QK^{\\top}/\\sqrt{d_k})V$。若输入向量各分量独立且均值为 $0$、方差为 $1$，当维度 $d_k$ 从 $64$ 增大到 $256$ 且**不除以 $\\sqrt{d_k}$** 时，点积的标准差会变成原来的多少倍？这会对反向传播带来什么后果？\n2. **迁移实践题**：结合艾宾浩斯遗忘模型 $R(t) = e^{-t/S}$，说明为什么「学完立刻连看 5 遍」不如「间隔 $1$ 天、$6$ 天各做一次主动回忆」有效？\n\n> 写完后发送给我批改；如果某道题没想透，也可以点下方「存为错题闪卡」收进每日复习队列。`;
  }

  if (req.mode === 'feynman') {
    return `## 费曼复述点评（演示模式 · 8.5 / 10 分）\n\n你刚刚的表达抓住了核心脉络：\n\n- **讲得好的地方**：思路清晰，敢于用自己的话组织语言——这本身就是一次高质量的主动回忆，正在拉高记忆稳定性 $S$。\n- **可以更精准的一处**：试着再补充一个**「反例」**（例如：如果不这样做，具体会在什么边界条件下失效？），概念边界会立刻变得刀锋般清晰。\n- **下一步建议**：点下方「存为错题闪卡」，把你刚才最容易卡壳的那半句话做成闪卡，明天花 10 秒再验证一遍！\n\n> 💡 在「设置」填入你的 Gemini 或 OpenAI 兼容 API Key 后，家教会逐字精批你的任意专业解答。`;
  }

  return `## 苏格拉底引导反馈\n\n你提到的「${p.slice(0, 36)}${p.length > 36 ? '…' : ''}」是一个非常好的切入点！顺着这个思路，我先不直接给标准结论，请你顺手想两个小问题：\n\n1. **核心机制**：如果把当前问题里的关键约束条件拿掉（例如去掉 $\\frac{1}{\\sqrt{d_k}}$，或不做间隔复习），系统最先崩塌的环节是什么？\n2. **迁移验证**：你能举一个自己最近学习里遇到的真实场景，套用这个原理吗？\n\n把你的想法发给我，我们一起把最后一层窗户纸捅破！`;
}


