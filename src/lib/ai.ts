import { GoogleGenAI } from '@google/genai';
import type {
  AISettings,
  AITemplate,
  ChecklistEntry,
  OutputFormat,
  StudyItem,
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
      '你是 Folio（折页）的极简学习整理助手。你的目标是将杂乱的学习资料提炼成高密度、极易复习的结构化知识，避免废话和套话。',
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
      summary: '已从自注意力机制摘录中提炼 3 张核心考点闪卡并加入今日复习。',
      flashcards: [
        {
          front: 'Transformer 为什么要在点积注意力中除以 √d_k（维度平方根）？',
          back: '当向量维度 d_k 较大时，Q 和 K 的点积方差会随之变大，导致 softmax 陷入极端饱和区、梯度趋近于 0。除以 √d_k 可以将点积方差拉回 1 左右，保证反向传播梯度稳定。',
          hint: '关键词：方差、softmax 饱和、梯度消失',
        },
        {
          front: '自注意力机制中的 Query (Q)、Key (K)、Value (V) 分别扮演什么角色？',
          back: 'Q 表示当前词「想查询什么信息」，K 表示每个词「对外展示的检索标签」，V 表示每个词「实际携带的内容」。用 Q 去匹配所有 K 得到权重，再对 V 加权求和。',
          hint: '类比图书馆检索：查询词 / 索引标签 / 书籍正文',
        },
        {
          front: '相比 RNN，多头自注意力（Multi-Head Self-Attention）的两个最大优势是什么？',
          back: '1）摆脱按时间步串行计算，支持大规模 GPU 并行训练；2）任意两位置距离恒为 O(1)，天然擅长捕捉长距离依赖，且多头能同时关注语法、指代、语义等不同子空间。',
          hint: '并行度 + 长距离依赖 + 多子空间',
        },
      ],
      usedProvider: '免 Key 演示模式',
    };
  }

  if (template.format === 'checklist') {
    return {
      tags,
      checklist: [
        { id: uid('ck'), text: '手写一遍 Q、K、V 三个线性投影矩阵的维度变化', note: '从 (seq_len, d_model) 映射到多头 (heads, seq_len, d_k)', done: false },
        { id: uid('ck'), text: '验证 QK^T 缩放因子 1/√d_k 对 softmax 分布的影响', note: '可用 5 行 Python 对比 d_k=64 时缩放前后的梯度大小', done: false },
        { id: uid('ck'), text: '区分 Encoder 双向注意力与 Decoder 因果掩码（Causal Mask）', note: '预测下一个词时必须把未来位置设为 -∞', done: false },
        { id: uid('ck'), text: '在 Folio 复习页完成 3 张自注意力考点卡片自测', note: '合上笔记能说出 Q/K/V 含义即算过关', done: false },
      ],
      usedProvider: '免 Key 演示模式',
    };
  }

  if (template.format === 'terms') {
    return {
      tags,
      terms: [
        {
          term: 'Self-Attention',
          subtitle: '自注意力机制 · Attention(Q,K,V)',
          definition: '让序列中的每个词直接与序列内所有词计算相关性权重，从而动态汇总上下文信息。',
          example: '理解「苹果发布新款手机，它卖得很火」时，自注意力会把「它」高权重连向「手机」。',
        },
        {
          term: 'Scaled Dot-Product',
          subtitle: '缩放点积 · ÷ √d_k',
          definition: '在计算 Q 和 K 点积后除以特征维度的平方根，避免大维度导致 softmax 梯度消失。',
          example: '当 d_k = 64 时，点积结果先除以 8 再送入 softmax。',
        },
        {
          term: 'Multi-Head Attention',
          subtitle: '多头注意力',
          definition: '并行运行多组独立的注意力投影头，让模型同时在不同表示子空间捕捉多样关系。',
          example: '第 1 个头关注主谓搭配，第 2 个头关注代词指代，最后拼接融合。',
        },
      ],
      usedProvider: '免 Key 演示模式',
    };
  }

  const isFeynman = template.id === 'tpl-feynman' || /费曼|白话/.test(template.name);
  const markdown = isFeynman
    ? `### 一个秒懂的生活类比\n想象你在一场圆桌讨论里听大家发言：**自注意力机制**就像每个人手里都拿着三张卡——\n- **Q（需求卡）**：我现在想听懂什么问题？\n- **K（名片卡）**：我擅长聊哪个话题？\n- **V（干货卡）**：我具体要分享的观点是什么？\n\n每当轮到你整理思路，你把自己的 **Q** 跟在场所有人的 **K** 快速对一遍：最对口的人你给 80% 注意力，不太相关的给 5%，最后按权重把大家的 **V** 融合成你此刻的理解。\n\n### 为什么比老式 RNN 强得多？\n- 老式 RNN 像传话游戏，必须从第 1 个人依次传到第 100 个人，既慢又容易传丢开头的话；\n- Transformer 让全场所有人**同一瞬间直接对视交流**，所以 GPU 可以全面并行，长文章开头和结尾也能瞬间呼应。\n\n### 常见误区纠正\n> 误区：以为 Q、K、V 是人为标好的标签。其实它们都是同一个输入向量乘以 3 组可学习权重矩阵自动演化出来的。`
    : `### 一句话核心结论\n**Transformer 用可全并行的「自注意力机制」取代了串行 RNN，让序列中任意两个词都能一步直连建立全局依赖。**\n\n### 核心逻辑大纲\n- **核心公式**：\`Attention(Q, K, V) = softmax(Q K^T / sqrt(d_k)) V\`\n- **三元组分工**：\`Query\` 发起检索意图，\`Key\` 提供匹配索引，\`Value\` 承载被汇总的实际语义内容。\n- **为什么除以 √d_k**：稳定点积数值尺度，防止高维下 \`softmax\` 进入饱和区引发梯度消失。\n- **多头注意力（Multi-Head）**：拆成多个子空间并行关注语法、指代与长程语义，再拼接输出。\n\n### 深层洞察\n> 自注意力本身没有顺序概念，因此 Transformer 在实际架构中必须额外注入「位置编码（Positional Encoding）」来告诉模型词的先后次序。`;

  return { tags, markdown, usedProvider: '免 Key 演示模式' };
}
