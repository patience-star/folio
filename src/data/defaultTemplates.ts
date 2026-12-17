import type { AITemplate } from '../types';

export const DEFAULT_TEMPLATES: AITemplate[] = [
  {
    id: 'tpl-structured-notes',
    name: '结构化精华笔记',
    shortName: '精华笔记',
    description: '提炼核心结论、逻辑大纲与关键要点，适合长文章与网课资料。',
    format: 'markdown',
    prompt:
      '请将这份学习资料整理成清晰、克制的结构化精华笔记。使用中文 Markdown 输出，包含：1）一句话核心结论；2）3~5 条分点逻辑大纲（加粗关键概念）；3）一个最容易忽略的深层洞察。语言凝练，杜绝空话。',
    isBuiltIn: true,
    createdAt: 1,
  },
  {
    id: 'tpl-flashcards',
    name: '问答复习闪卡',
    shortName: '复习闪卡',
    description: '自动提炼高价值考点，生成一问一答卡片并加入每日遗忘曲线复习。',
    format: 'flashcards',
    prompt:
      '请从这份资料中提炼 3~5 张高质量的主动回忆问答闪卡。每张卡片只考一个核心知识点，问题具体、避免泛泛而谈，答案简洁准确，并给一个简短提示词（hint）。',
    isBuiltIn: true,
    createdAt: 2,
  },
  {
    id: 'tpl-feynman',
    name: '费曼白话讲解',
    shortName: '费曼白话',
    description: '把晦涩的论文或专业概念，用生活类比和大白话重新讲透。',
    format: 'markdown',
    prompt:
      '请使用费曼学习法，把这份资料改写成通俗易懂的白话讲解。要求：1）用一个贴近日常生活的类比开场；2）拆解核心机制，不用堆砌术语；3）列出 2 个初学者最容易产生的误区并纠正。',
    isBuiltIn: true,
    createdAt: 3,
  },
  {
    id: 'tpl-checklist',
    name: '实操步骤清单',
    shortName: '实操清单',
    description: '把教程、攻略或方法论拆成可逐项打勾执行的行动清单。',
    format: 'checklist',
    prompt:
      '请将这份资料整理成一份按先后顺序排列的可执行实操清单（4~7 步）。每一步用动词开头，简明扼要，并在 note 字段补充关键注意事项或参数。',
    isBuiltIn: true,
    createdAt: 4,
  },
  {
    id: 'tpl-glossary',
    name: '概念术语卡片',
    shortName: '术语词典',
    description: '提取专有名词、中英对照、核心公式及一句话例句解释。',
    format: 'terms',
    prompt:
      '请从这份资料中提取 4~6 个最关键的专有名词、核心概念或公式。为每条提供术语名、英文/副标题（subtitle）、精准的一句话定义（definition）以及一个具体使用例句或场景（example）。',
    isBuiltIn: true,
    createdAt: 5,
  },
];
