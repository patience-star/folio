import type { Flashcard, StudyItem, StudyOutput } from '../types';

const now = Date.now();
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

export const DEMO_ITEMS: StudyItem[] = [
  {
    id: 'demo-item-1',
    title: '为什么「主动回忆 + 间隔重复」比反复划重点有效 3 倍？',
    sourceType: 'text',
    rawContent:
      '认知心理学研究表明，反复重读教材和荧光笔划重点会制造「熟练度错觉」（Illusion of Competence）——因为文字看起来眼熟，大脑误以为自己已经掌握了。真正的长期记忆形成依赖两个核心机制：\n\n1. 主动回忆（Active Recall）：合上书本，强迫大脑在没有提示的情况下把知识提取出来。每一次费力的「提取」都会强化神经突触连接，这就是测试效应（Testing Effect）。\n2. 间隔重复（Spaced Repetition）：在即将遗忘的临界点进行复习，而不是考前通宵突击。像 SM-2 这类算法会根据每次回忆的轻松程度动态拉长复习间隔（1 天 → 6 天 → 15 天），用最少时间守住 90% 以上的记忆留存率。\n\n实践建议：每次看完文章或网课，花 2 分钟把核心观点改写成 3 个问题卡片，第二天开始每天用碎片时间刷 5 分钟即可。',
    tags: ['学习方法', '认知科学', '高效复习'],
    status: 'organized',
    starred: true,
    createdAt: now - 3 * DAY,
    updatedAt: now - 2 * HOUR,
  },
  {
    id: 'demo-item-2',
    title: 'PWA 移动端适配与原生手感 Checklist',
    sourceType: 'url',
    sourceUrl: 'https://web.dev/learn/pwa',
    rawContent:
      '制作面向手机和平板的 PWA（Progressive Web App）时，要想获得接近原生 App 的手感，需要重点处理几个容易被忽略的细节：\n- 使用 100dvh 替代 100vh，避免 iOS Safari 和 Chrome 地址栏动态伸缩导致底部导航被裁切。\n- 开启 viewport-fit=cover 并结合 env(safe-area-inset-bottom) 适配刘海屏与底部手势横条。\n- 所有输入框字号不小于 16px，防止 iOS 聚焦输入框时触发自动页面放大。\n- 交互触控热区保持至少 44x44px，平板横屏（>= 768px）切换为左右双栏 Master-Detail 布局。\n- 配置 manifest.webmanifest、apple-touch-icon.png 和 Service Worker，实现离线打开和桌面图标。',
    tags: ['PWA', '前端开发', '移动端体验'],
    status: 'organized',
    starred: false,
    createdAt: now - 2 * DAY,
    updatedAt: now - 6 * HOUR,
  },
  {
    id: 'demo-item-3',
    title: 'Attention Is All You Need — 自注意力机制核心摘录',
    sourceType: 'pdf',
    mediaFileName: 'attention-notes-excerpt.pdf',
    rawContent:
      'Transformer 架构完全摒弃了循环神经网络（RNN）的顺序计算限制，仅依靠自注意力机制（Self-Attention）来捕捉序列中任意两个位置之间的全局依赖关系。\n\n核心公式：Attention(Q, K, V) = softmax(Q K^T / sqrt(d_k)) V。\n\n其中每个输入词元会被线性投影成三个向量：Query（我想找什么信息）、Key（我身上有什么标签）、Value（我实际携带的内容）。通过计算 Q 和所有 K 的点积并除以维度平方根 sqrt(d_k) 进行缩放，防止维度过大导致 softmax 进入梯度消失区。Multi-Head Attention（多头注意力）则让模型同时在多个子空间里分别关注语法、指代和语义关系，并且天生支持大规模 GPU 并行训练。',
    tags: ['AI', 'Transformer', '待整理'],
    status: 'inbox',
    starred: false,
    createdAt: now - 5 * HOUR,
    updatedAt: now - 5 * HOUR,
  },
];

export const DEMO_OUTPUTS: StudyOutput[] = [
  {
    id: 'demo-out-1',
    itemId: 'demo-item-1',
    templateId: 'tpl-structured-notes',
    templateName: '结构化精华笔记',
    format: 'markdown',
    markdown: `### 一句话核心结论
**被动重读只会制造「眼熟的错觉」，真正把短期信息刻进长期记忆的是「费力提取（主动回忆）+ 卡着遗忘点复习（间隔重复）」。**

### 核心逻辑大纲
- **警惕熟练度错觉**：划重点与反复通读让大脑感到轻松，反而说明神经回路没有受到有效刺激。
- **测试效应（Testing Effect）**：合上资料自己回答问题，提取过程越需要动脑，记忆痕迹巩固得越牢。
- **动态遗忘曲线（SM-2）**：按「1 天 → 6 天 → 15 天」递增间隔复习，在快忘但还没全忘的临界点触发巩固，投入产出比最高。

### 最容易忽略的洞察
> 整理闪卡本身就是第一次高质量的主动回忆——把一段长文压缩成 3 个精准问题，比收藏 100 篇文章更有价值。`,
    createdAt: now - 2 * DAY,
    updatedAt: now - 2 * DAY,
  },
  {
    id: 'demo-out-2',
    itemId: 'demo-item-1',
    templateId: 'tpl-flashcards',
    templateName: '问答复习闪卡',
    format: 'flashcards',
    cardCount: 3,
    summary: '已生成 3 张高留存复习卡片，并同步加入每日遗忘曲线队列。',
    createdAt: now - 2 * DAY,
    updatedAt: now - 2 * DAY,
  },
  {
    id: 'demo-out-3',
    itemId: 'demo-item-2',
    templateId: 'tpl-checklist',
    templateName: '实操步骤清单',
    format: 'checklist',
    checklist: [
      {
        id: 'ck-1',
        text: '使用 100dvh 替代 100vh 控制主容器高度',
        note: '避免手机浏览器地址栏展开时遮挡底部导航栏',
        done: true,
      },
      {
        id: 'ck-2',
        text: '开启 viewport-fit=cover 并预留安全区内边距',
        note: '在底部栏使用 env(safe-area-inset-bottom) 避开手势横条',
        done: true,
      },
      {
        id: 'ck-3',
        text: '将全部输入框字号设为至少 16px',
        note: '彻底避免 iOS Safari 聚焦输入框时的画面自动放大',
        done: false,
      },
      {
        id: 'ck-4',
        text: '为平板横屏（>= 768px）启用双栏分屏视图',
        note: '左侧资料列表 + 右侧阅读与整理工作区，充分利用大屏空间',
        done: false,
      },
      {
        id: 'ck-5',
        text: '配置 manifest.webmanifest、180px 苹果图标与 Service Worker',
        note: '通过 HTTPS 部署后即可「添加到主屏幕」离线使用',
        done: false,
      },
    ],
    createdAt: now - 1 * DAY,
    updatedAt: now - 6 * HOUR,
  },
  {
    id: 'demo-out-4',
    itemId: 'demo-item-2',
    templateId: 'tpl-glossary',
    templateName: '概念术语卡片',
    format: 'terms',
    terms: [
      {
        term: 'PWA',
        subtitle: 'Progressive Web App · 渐进式网页应用',
        definition: '利用现代浏览器能力，使网页可安装到手机/平板桌面并支持离线运行的轻量应用形态。',
        example: '无需上架 App Store，用户在 Safari 点「添加到主屏幕」即可全屏启动 Folio。',
      },
      {
        term: '100dvh',
        subtitle: 'Dynamic Viewport Height · 动态视口高度',
        definition: '随移动端浏览器地址栏隐藏或展开实时变化的 CSS 高度单位。',
        example: '给根容器设置 height: 100dvh 可确保手机底部标签栏始终贴底可见。',
      },
      {
        term: 'Safe Area Inset',
        subtitle: 'env(safe-area-inset-*) · 安全区域边距',
        definition: '系统提供的 CSS 环境变量，用于避开刘海屏、灵动岛和底部 Home 指示条。',
        example: 'padding-bottom: calc(8px + env(safe-area-inset-bottom))。',
      },
    ],
    createdAt: now - 1 * DAY,
    updatedAt: now - 1 * DAY,
  },
];

export const DEMO_FLASHCARDS: Flashcard[] = [
  {
    id: 'demo-card-1',
    itemId: 'demo-item-1',
    itemTitle: '为什么「主动回忆 + 间隔重复」比反复划重点有效 3 倍？',
    front: '什么是「熟练度错觉（Illusion of Competence）」？为什么划重点容易触发它？',
    back: '熟练度错觉是指大脑把「看着眼熟」误判为「已经记住」。反复通读和划重点属于被动输入，几乎不需要从记忆中检索信息，因此虽然过程轻松，但考试或应用时依然想不起来。',
    hint: '关键词：眼熟 vs 主动提取',
    easeFactor: 2.5,
    interval: 0,
    repetitions: 0,
    nextReviewAt: now - HOUR,
    createdAt: now - 2 * DAY,
  },
  {
    id: 'demo-card-2',
    itemId: 'demo-item-1',
    itemTitle: '为什么「主动回忆 + 间隔重复」比反复划重点有效 3 倍？',
    front: '为什么间隔重复要在「快要忘记的临界点」复习，而不是学完马上连背 10 遍？',
    back: '在即将遗忘时强迫大脑重新提取记忆，所需的认知努力更高，能给大脑发出强烈信号去加固长期记忆通道；相比之下，连续机械重复的边际收益极低且容易迅速遗忘。',
    hint: '思考：提取难度与记忆巩固的关系',
    easeFactor: 2.5,
    interval: 0,
    repetitions: 0,
    nextReviewAt: now - 30 * 60 * 1000,
    createdAt: now - 2 * DAY,
  },
  {
    id: 'demo-card-3',
    itemId: 'demo-item-1',
    itemTitle: '为什么「主动回忆 + 间隔重复」比反复划重点有效 3 倍？',
    front: '如何用最低成本把「收藏夹吃灰」变成「有效吸收」？',
    back: '收集资料后只花 1~2 分钟，用 AI 或自己将其提炼成 3~5 张具体问答闪卡并进入每日复习流，每天用 5 分钟碎片时间完成当日到期卡片即可。',
    hint: '收集 → 提炼卡片 → 每日 5 分钟',
    easeFactor: 2.5,
    interval: 1,
    repetitions: 1,
    nextReviewAt: now - 10 * 60 * 1000,
    createdAt: now - 2 * DAY,
  },
];
