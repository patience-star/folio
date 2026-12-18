import type {
  AnnotationLayer,
  Flashcard,
  StudyItem,
  StudyOutput,
} from '../types';
import { db, saveAnnotationLayer, saveMediaBlobs } from '../lib/db';

const SAMPLE_SEEDED_FLAG = 'folio.sample.v19.seeded';
export const SAMPLE_ITEM_ID = 'sample-calculus-mvt-v19';

/**
 * Assemble an array of JPEG data URLs (with known pixel dimensions) into a
 * 100% standards-compliant multi-page PDF 1.4 Blob completely offline in browser.
 */
function buildPdfFromJpegPages(
  pages: { jpegBytes: Uint8Array; widthPx: number; heightPx: number }[]
): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushStr = (s: string) => {
    const bytes = enc.encode(s);
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object numbering:
  // 1: Catalog
  // 2: Pages
  // For each page i (0..N-1):
  //   pageObj = 3 + i*3
  //   imgObj  = 4 + i*3
  //   cntObj  = 5 + i*3
  const pageObjIds = pages.map((_, i) => 3 + i * 3);
  const totalObjects = 2 + pages.length * 3;
  const offsets: number[] = new Array(totalObjects + 1).fill(0);

  // 1: Catalog
  offsets[1] = offset;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  offsets[2] = offset;
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`
  );

  // A4 dimensions in PDF points (595.28 x 841.89)
  const ptW = 595.28;
  const ptH = 841.89;

  pages.forEach((pg, idx) => {
    const pageId = 3 + idx * 3;
    const imgId = 4 + idx * 3;
    const cntId = 5 + idx * 3;
    const imgName = `/Im${idx + 1}`;

    // Page object
    offsets[pageId] = offset;
    pushStr(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW.toFixed(2)} ${ptH.toFixed(2)}] ` +
        `/Resources << /XObject << ${imgName} ${imgId} 0 R >> >> /Contents ${cntId} 0 R >>\nendobj\n`
    );

    // JPEG Image XObject
    offsets[imgId] = offset;
    pushStr(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.widthPx} /Height ${pg.heightPx} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(pg.jpegBytes);
    pushStr('\nendstream\nendobj\n');

    // Content stream drawing the page image full-bleed
    const content = `q\n${ptW.toFixed(2)} 0 0 ${ptH.toFixed(2)} 0 0 cm\n${imgName} Do\nQ\n`;
    const contentBytes = enc.encode(content);
    offsets[cntId] = offset;
    pushStr(`${cntId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('endstream\nendobj\n');
  });

  // Cross-reference table
  const xrefOffset = offset;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  // Copy into a clean ArrayBuffer for strict BlobPart compatibility
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }
  return new Blob([merged.buffer], { type: 'application/pdf' });
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Render a crisp 2-page Chinese + Mathematics editorial lecture handout PDF
 * directly on offscreen canvases (high-DPI A4, ~140KB total, zero external network required).
 */
function renderSampleCalculusPdf(): Blob {
  const W = 1240;
  const H = 1754;
  const sans =
    '"PingFang SC", "Noto Sans SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, sans-serif';
  const serif =
    '"Noto Serif SC", "Songti SC", "STSong", Georgia, serif';

  const makePage = (draw: (ctx: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    // Crisp warm academic paper background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    draw(ctx);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    return {
      jpegBytes: dataUrlToUint8Array(dataUrl),
      widthPx: W,
      heightPx: H,
    };
  };

  // Page 1: Lagrange Mean Value Theorem + Geometric Intuition Graph + Example
  const page1 = makePage((ctx) => {
    // Top editorial header strip
    ctx.fillStyle = '#71717A';
    ctx.font = `500 22px ${sans}`;
    ctx.fillText('FOLIO 示例讲义 · 高等数学精讲第 04 讲', 96, 98);
    ctx.textAlign = 'right';
    ctx.fillText('第 1 页 / 共 2 页', W - 96, 98);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#E4E4E7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(96, 122);
    ctx.lineTo(W - 96, 122);
    ctx.stroke();

    // Main title
    ctx.fillStyle = '#18181B';
    ctx.font = `700 46px ${serif}`;
    ctx.fillText('微分中值定理与泰勒展开', 96, 200);

    ctx.fillStyle = '#52525B';
    ctx.font = `400 24px ${sans}`;
    ctx.fillText('核心目标：理解函数局部导数与整体变化率之间的桥梁，掌握常见不等式证明套路。', 96, 248);

    // Section 1: Rolle's Theorem
    ctx.fillStyle = '#18181B';
    ctx.font = `700 30px ${serif}`;
    ctx.fillText('一、罗尔定理（Rolle Theorem）', 96, 332);

    ctx.fillStyle = '#27272A';
    ctx.font = `400 25px ${sans}`;
    ctx.fillText('若函数 f(x) 满足：① 闭区间 [a, b] 连续；② 开区间 (a, b) 可导；③ f(a) = f(b)，', 96, 382);
    ctx.fillText('则至少存在一点 ξ ∈ (a, b)，使得 f\'(ξ) = 0。', 96, 424);

    // Section 2: Lagrange Mean Value Theorem Box
    ctx.fillStyle = '#18181B';
    ctx.font = `700 30px ${serif}`;
    ctx.fillText('二、拉格朗日中值定理（核心高频考点）', 96, 514);

    drawRoundedRect(ctx, 96, 544, W - 192, 232, 16);
    ctx.fillStyle = '#FAFAF8';
    ctx.fill();
    ctx.strokeStyle = '#D4D4D8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#27272A';
    ctx.font = `400 24px ${sans}`;
    ctx.fillText('设 f(x) 在 [a, b] 上连续，在 (a, b) 内可导，则存在 ξ ∈ (a, b) 使得：', 132, 598);

    // Core formula line (highlighted in demo annotations!)
    ctx.fillStyle = '#111827';
    ctx.font = `italic 700 38px Georgia, "Times New Roman", serif`;
    ctx.fillText('f\'(ξ)  =  [ f(b) − f(a) ] / (b − a)', 148, 678);

    ctx.fillStyle = '#52525B';
    ctx.font = `400 22px ${sans}`;
    ctx.fillText('等价有限增量形式：f(b) − f(a) = f\'(ξ)(b − a)  （证明函数差值不等式的第一工具）', 132, 742);

    // Geometric Intuition Vector Diagram
    ctx.fillStyle = '#18181B';
    ctx.font = `700 30px ${serif}`;
    ctx.fillText('三、几何直观：切线平行于割线', 96, 862);

    drawRoundedRect(ctx, 96, 892, W - 192, 340, 16);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E4E4E7';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Axes
    const ox = 180;
    const oy = 1170;
    ctx.strokeStyle = '#71717A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ox - 20, oy);
    ctx.lineTo(ox + 840, oy);
    ctx.moveTo(ox, oy + 20);
    ctx.lineTo(ox, oy - 240);
    ctx.stroke();

    // Curve y = f(x)
    ctx.strokeStyle = '#18181B';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(ox + 80, oy - 48);
    ctx.bezierCurveTo(ox + 260, oy - 230, ox + 520, oy - 240, ox + 720, oy - 146);
    ctx.stroke();

    // Secant line A -> B
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.moveTo(ox + 80, oy - 48);
    ctx.lineTo(ox + 720, oy - 146);
    ctx.stroke();
    ctx.setLineDash([]);

    // Parallel tangent line at xi
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(ox + 210, oy - 178);
    ctx.lineTo(ox + 580, oy - 235);
    ctx.stroke();

    // Key points
    const drawDot = (x: number, y: number, color: string, label: string, dx: number, dy: number) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `600 22px ${sans}`;
      ctx.fillText(label, x + dx, y + dy);
    };
    drawDot(ox + 80, oy - 48, '#2563EB', 'A(a, f(a))', -12, 34);
    drawDot(ox + 720, oy - 146, '#2563EB', 'B(b, f(b))', -20, 36);
    drawDot(ox + 395, oy - 206, '#DC2626', 'P(ξ, f(ξ))  切线 ∥ 割线 AB', -60, -18);

    // Classic Exercise
    ctx.fillStyle = '#18181B';
    ctx.font = `700 30px ${serif}`;
    ctx.fillText('四、课堂演练（试着用平板笔直接在下方空白处推导！）', 96, 1320);

    ctx.fillStyle = '#27272A';
    ctx.font = `400 25px ${sans}`;
    ctx.fillText('【例 1】证明：对任意实数 x, y，恒有不等式  | sin x − sin y | ≤ | x − y |。', 96, 1372);
    ctx.fillStyle = '#71717A';
    ctx.font = `400 22px ${sans}`;
    ctx.fillText('提示：当 x ≠ y 时，对 f(t) = sin t 在区间 [x, y] 上应用拉格朗日中值定理，并利用 |cos ξ| ≤ 1。', 96, 1418);

    // Dotted scratch box for handwriting right on Page 1
    drawRoundedRect(ctx, 96, 1456, W - 192, 210, 14);
    ctx.strokeStyle = '#D4D4D8';
    ctx.setLineDash([8, 8]);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#A1A1AA';
    ctx.font = `400 21px ${sans}`;
    ctx.fillText('手写推导区（点顶部「钢笔」可直接书写，也可点页底「插入笔记页」加一页横线纸）', 124, 1500);
  });

  // Page 2: Cauchy MVT + Taylor Expansion + Exam Pitfalls
  const page2 = makePage((ctx) => {
    ctx.fillStyle = '#71717A';
    ctx.font = `500 22px ${sans}`;
    ctx.fillText('FOLIO 示例讲义 · 高等数学精讲第 04 讲', 96, 98);
    ctx.textAlign = 'right';
    ctx.fillText('第 2 页 / 共 2 页', W - 96, 98);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#E4E4E7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(96, 122);
    ctx.lineTo(W - 96, 122);
    ctx.stroke();

    ctx.fillStyle = '#18181B';
    ctx.font = `700 32px ${serif}`;
    ctx.fillText('五、柯西中值定理与洛必达法则', 96, 200);

    drawRoundedRect(ctx, 96, 232, W - 192, 178, 16);
    ctx.fillStyle = '#FAFAF8';
    ctx.fill();
    ctx.strokeStyle = '#D4D4D8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#27272A';
    ctx.font = `400 24px ${sans}`;
    ctx.fillText('若 f(x), g(x) 在 [a, b] 连续、(a, b) 可导且 g\'(x) ≠ 0，则存在 ξ ∈ (a, b) 使：', 132, 286);
    ctx.fillStyle = '#111827';
    ctx.font = `italic 700 34px Georgia, "Times New Roman", serif`;
    ctx.fillText('[ f(b) − f(a) ] / [ g(b) − g(a) ]  =  f\'(ξ) / g\'(ξ)', 148, 358);

    ctx.fillStyle = '#18181B';
    ctx.font = `700 32px ${serif}`;
    ctx.fillText('六、泰勒公式（带拉格朗日余项）', 96, 502);

    ctx.fillStyle = '#27272A';
    ctx.font = `400 25px ${sans}`;
    ctx.fillText('当需要高阶导数信息（如 f"(ξ)）时，优先考虑在端点或中点处做泰勒展开：', 96, 554);

    drawRoundedRect(ctx, 96, 586, W - 192, 166, 16);
    ctx.fillStyle = '#FAFAF8';
    ctx.fill();
    ctx.strokeStyle = '#D4D4D8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#111827';
    ctx.font = `italic 700 30px Georgia, "Times New Roman", serif`;
    ctx.fillText('f(x) = f(x₀) + f\'(x₀)(x − x₀) + f"(ξ)/2! · (x − x₀)²', 136, 658);
    ctx.fillStyle = '#52525B';
    ctx.font = `400 22px ${sans}`;
    ctx.fillText('记住两个常见选择：求极值/极限用佩亚诺余项 o((x−x₀)ⁿ)，做区间不等式证明用拉格朗日余项。', 132, 718);

    ctx.fillStyle = '#18181B';
    ctx.font = `700 32px ${serif}`;
    ctx.fillText('七、常见易错点检查清单', 96, 846);

    const bullets = [
      '1. 忘记验证区间端点连续性与开区间可导性，直接套公式导致扣分。',
      '2. 看到含两个函数之比或 f\'(ξ)/g\'(ξ) 时，盲目构造辅助函数而忽略柯西中值定理。',
      '3. 题目出现二阶导数 f"(ξ) 或中点 f((a+b)/2) 时，优先在 x₀ = (a+b)/2 处泰勒展开两项相减。',
      '4. 记住区间对称性：令 x = a 与 x = b 分别展开再相减，可自动消去一阶导数项。',
    ];
    ctx.fillStyle = '#27272A';
    ctx.font = `400 25px ${sans}`;
    bullets.forEach((line, i) => {
      ctx.fillText(line, 96, 908 + i * 58);
    });

    // Bottom scratch space
    drawRoundedRect(ctx, 96, 1180, W - 192, 460, 16);
    ctx.fillStyle = '#FFFEFB';
    ctx.fill();
    ctx.strokeStyle = '#E4E4E7';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Subtle lined pattern inside scratch box
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.5;
    for (let y = 1250; y < 1610; y += 54) {
      ctx.beginPath();
      ctx.moveTo(120, y);
      ctx.lineTo(W - 120, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#9CA3AF';
    ctx.font = `400 22px ${sans}`;
    ctx.fillText('自由批注与错题反思区（试试用「T 文字」工具点击此处输入 $LaTeX$ 公式批注）', 124, 1226);
  });

  return buildPdfFromJpegPages([page1, page2]);
}

/**
 * Import (or re-import) one curated, high-craft Chinese Mathematics PDF lecture handout
 * complete with pre-drawn silky Notes+ ink annotations, a LaTeX text box, an inserted
 * lined derivation page, a structured LaTeX summary note, and 3 SM-2 flashcards.
 */
export async function importCuratedSampleHandout(): Promise<StudyItem> {
  const now = Date.now();
  const pdfBlob = renderSampleCalculusPdf();
  const blobId = 'sample-blob-calculus-pdf';
  const insertedPageId = 'sample-pg-lined-1';

  const rawExtractedText = [
    '[第 1 页] 微分中值定理与泰勒展开',
    '一、罗尔定理：若 f(x) 在 [a, b] 连续、(a, b) 可导且 f(a) = f(b)，则存在 ξ ∈ (a, b) 使得 f\'(ξ) = 0。',
    '二、拉格朗日中值定理：若 f(x) 在 [a, b] 连续、(a, b) 可导，则存在 ξ ∈ (a, b) 使得 f\'(ξ) = [f(b) - f(a)] / (b - a)。',
    '三、几何直观：曲线上至少存在一点的切线平行于端点连成的割线 AB。',
    '四、例 1：证明对任意实数 x, y，恒有 |sin x - sin y| ≤ |x - y|。',
    '',
    '[第 2 页] 柯西中值定理与泰勒公式',
    '五、柯西中值定理：[f(b)-f(a)] / [g(b)-g(a)] = f\'(ξ) / g\'(ξ)（要求 g\'(x) ≠ 0）。',
    '六、带拉格朗日余项的泰勒公式：f(x) = f(x0) + f\'(x0)(x-x0) + f"(ξ)/2! · (x-x0)^2。',
  ].join('\n');

  const sampleItem: StudyItem = {
    id: SAMPLE_ITEM_ID,
    title: '高等数学讲义 · 微分中值定理与泰勒展开（示例）',
    sourceType: 'pdf',
    rawContent: rawExtractedText,
    mediaMimeType: 'application/pdf',
    mediaFileName: '高等数学04-微分中值定理与泰勒展开.pdf',
    attachments: [
      {
        id: blobId,
        name: '高等数学04-微分中值定理与泰勒展开.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdfBlob.size,
        storedInBlobStore: true,
      },
    ],
    insertedPages: [
      {
        id: insertedPageId,
        afterPdfPage: 1,
        template: 'lined',
        createdAt: now,
      },
    ],
    tags: ['高数', '示例讲义', '期末重点'],
    status: 'organized',
    starred: true,
    createdAt: now,
    updatedAt: now,
  };

  // Pre-drawn silky highlighter + red fountain oval + on-PDF LaTeX note box on Page 1
  const ovalPoints = Array.from({ length: 34 }, (_, i) => {
    const ang = (i / 33) * Math.PI * 2.08 - 0.35;
    return {
      x: Number((0.365 + 0.255 * Math.cos(ang)).toFixed(4)),
      y: Number((0.382 + 0.036 * Math.sin(ang)).toFixed(4)),
      p: Number((0.45 + 0.35 * Math.sin((i / 33) * Math.PI)).toFixed(3)),
    };
  });

  const page1Layer: AnnotationLayer = {
    id: `${SAMPLE_ITEM_ID}::pdf:page-1`,
    itemId: SAMPLE_ITEM_ID,
    targetKey: 'pdf:page-1',
    strokes: [
      {
        id: 'sample-ink-hl-1',
        tool: 'highlighter',
        penStyle: 'highlighter',
        color: '#fde047',
        width: 0.026,
        opacity: 0.44,
        simulatedPressure: false,
        straight: true,
        points: [
          { x: 0.115, y: 0.382, p: 0.5 },
          { x: 0.615, y: 0.382, p: 0.5 },
        ],
      },
      {
        id: 'sample-ink-pen-1',
        tool: 'pen',
        penStyle: 'fountain',
        color: '#dc2626',
        width: 0.0044,
        opacity: 0.96,
        simulatedPressure: false,
        points: ovalPoints,
      },
    ],
    textBoxes: [
      {
        id: 'sample-txt-1',
        x: 0.635,
        y: 0.34,
        text: "必背核心！先验 $[a,b]$ 连续、$(a,b)$ 可导，再写 $f'(\\xi)=\\frac{f(b)-f(a)}{b-a}$",
        color: '#1e293b',
        fontSize: 14,
      },
    ],
    updatedAt: now,
  };

  // Helpful note box on the inserted lined derivation page
  const linedPageLayer: AnnotationLayer = {
    id: `${SAMPLE_ITEM_ID}::extra:${insertedPageId}`,
    itemId: SAMPLE_ITEM_ID,
    targetKey: `extra:${insertedPageId}`,
    strokes: [],
    textBoxes: [
      {
        id: 'sample-txt-lined-1',
        x: 0.06,
        y: 0.04,
        text: '这是插在 PDF 第 1 页后的「横线笔记纸」—— 试试选顶部钢笔，直接在这里手写例 1 的证明步骤！',
        color: '#2563eb',
        fontSize: 15,
      },
    ],
    updatedAt: now,
  };

  const sampleOutput: StudyOutput = {
    id: 'sample-out-notes-v19',
    itemId: SAMPLE_ITEM_ID,
    templateId: 'tpl-structured-notes',
    templateName: '结构化精华笔记',
    format: 'markdown',
    markdown: [
      '## 核心脉络：三大中值定理的关系',
      '',
      '- **罗尔定理**是特例（端点等高 $f(a)=f(b)$），推出水平切线 $f\'(\\xi)=0$。',
      '- **拉格朗日中值定理**是核心桥梁：',
      '$$f\'(\\xi) = \\frac{f(b) - f(a)}{b - a}, \\quad \\xi \\in (a, b)$$',
      '- **柯西中值定理**引入参数函数 $g(x)$，直接导出洛必达法则：',
      '$$\\frac{f(b) - f(a)}{g(b) - g(a)} = \\frac{f\'(\\xi)}{g\'(\\xi)}$$',
      '',
      '## 高频解题套路',
      '- 看到**一阶导数与函数差值**（如 $|\\sin x - \\sin y| \\le |x - y|$）→ 优先拉格朗日。',
      '- 看到**二阶导数 $f\'\'(\\xi)$** → 在端点或中点 $x_0 = \\frac{a+b}{2}$ 做带拉格朗日余项的泰勒展开。',
      '',
      '> 温馨提示：切回「原件笔记」标签即可直接在这份 2 页 PDF 讲义上用平板笔圈画、插页和做批注！',
    ].join('\n'),
    createdAt: now,
    updatedAt: now,
  };

  const sampleCards: Flashcard[] = [
    {
      id: 'sample-card-1-v19',
      itemId: SAMPLE_ITEM_ID,
      itemTitle: sampleItem.title,
      front: '拉格朗日中值定理的两个前提条件与核心结论是什么？',
      back: '前提：$f(x)$ 在闭区间 $[a,b]$ 连续，在开区间 $(a,b)$ 可导。\n\n结论：存在 $\\xi \\in (a,b)$ 使 $$f\'(\\xi) = \\frac{f(b) - f(a)}{b - a}$$',
      hint: '闭连续、开可导；切线斜率等于割线斜率',
      easeFactor: 2.5,
      interval: 0,
      repetitions: 0,
      nextReviewAt: now - 3000,
      createdAt: now,
    },
    {
      id: 'sample-card-2-v19',
      itemId: SAMPLE_ITEM_ID,
      itemTitle: sampleItem.title,
      front: '如何用拉格朗日中值定理两步证明 $|\\sin x - \\sin y| \\le |x - y|$？',
      back: '当 $x = y$ 时显然成立；当 $x \\ne y$ 时，对 $f(t)=\\sin t$ 在 $[x,y]$ 上用拉格朗日中值定理：\n$$|\\sin x - \\sin y| = |\\cos \\xi| \\cdot |x - y| \\le |x - y|$$',
      hint: '构造 $f(t)=\\sin t$，利用 $|\\cos\\xi|\\le 1$',
      easeFactor: 2.5,
      interval: 0,
      repetitions: 0,
      nextReviewAt: now - 2000,
      createdAt: now,
    },
    {
      id: 'sample-card-3-v19',
      itemId: SAMPLE_ITEM_ID,
      itemTitle: sampleItem.title,
      front: '证明题中遇到高阶导数 $f\'\'(\\xi)$ 时，为什么常用泰勒公式而不是只用拉格朗日？',
      back: '拉格朗日中值定理只联系到一阶导数 $f\'(\\xi)$；在端点或中点 $x_0=\\frac{a+b}{2}$ 处展开带**拉格朗日余项**的二阶泰勒公式，可直接引入 $\\frac{f\'\'(\\xi)}{2!}(x-x_0)^2$，两式相减还能消去 $f\'(x_0)$。',
      hint: '中点展开 + 两式相减消一阶项',
      easeFactor: 2.5,
      interval: 0,
      repetitions: 0,
      nextReviewAt: now - 1000,
      createdAt: now,
    },
  ];

  const pdfBuffer = await pdfBlob.arrayBuffer();
  await db.items.put(sampleItem);
  await saveMediaBlobs([
    {
      id: blobId,
      itemId: SAMPLE_ITEM_ID,
      name: sampleItem.mediaFileName!,
      mimeType: 'application/pdf',
      sizeBytes: pdfBuffer.byteLength,
      blob: pdfBlob,
      data: pdfBuffer,
      createdAt: now,
    },
  ]);
  await saveAnnotationLayer(page1Layer);
  await saveAnnotationLayer(linedPageLayer);
  await db.outputs.put(sampleOutput);
  await db.flashcards.bulkPut(sampleCards);

  localStorage.setItem(SAMPLE_SEEDED_FLAG, '1');
  return sampleItem;
}

/**
 * Automatically seed the curated sample PDF handout once if the user's library is empty,
 * and self-heal if an older WebKit session saved the sample metadata without its PDF binary.
 * Once deleted by the user, it will never reappear automatically unless re-imported from Settings.
 */
export async function ensureInitialSampleIfEmpty(): Promise<boolean> {
  const existingSample = await db.items.get(SAMPLE_ITEM_ID);
  if (existingSample) {
    const existingBlobs = await db.mediaBlobs.where('itemId').equals(SAMPLE_ITEM_ID).count();
    if (existingBlobs === 0) {
      const pdfBlob = renderSampleCalculusPdf();
      const pdfBuffer = await pdfBlob.arrayBuffer();
      await saveMediaBlobs([
        {
          id: 'sample-blob-calculus-pdf',
          itemId: SAMPLE_ITEM_ID,
          name: existingSample.mediaFileName || '高等数学04-微分中值定理与泰勒展开.pdf',
          mimeType: 'application/pdf',
          sizeBytes: pdfBuffer.byteLength,
          blob: pdfBlob,
          data: pdfBuffer,
          createdAt: Date.now(),
        },
      ]);
      return true;
    }
  }

  if (localStorage.getItem(SAMPLE_SEEDED_FLAG)) return false;
  const count = await db.items.count();
  if (count > 0) {
    localStorage.setItem(SAMPLE_SEEDED_FLAG, '1');
    return false;
  }
  await importCuratedSampleHandout();
  return true;
}
