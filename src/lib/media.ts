export interface CompressedImageResult {
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  sizeKB: number;
}

/**
 * Compress phone/tablet camera photos or long screenshots on-device via <canvas>
 * before storing in IndexedDB or sending to multimodal AI.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1600,
  quality = 0.84
): Promise<CompressedImageResult> {
  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(imageUrl);
    let { width, height } = img;

    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器不支持 Canvas 图像压缩');
    }

    // White background so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const mimeType = 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, quality);
    const sizeKB = Math.max(1, Math.round((dataUrl.length * 3) / 4 / 1024));

    return { dataUrl, mimeType, width, height, sizeKB };
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export interface ProcessedPdfResult {
  extractedText: string;
  pageCount: number;
  dataUrl?: string;
  sizeKB: number;
}

/**
 * Extract readable text from a PDF in-browser (for search and OpenAI-compatible APIs)
 * and retain base64 dataUrl (<= 6MB) for Gemini native multimodal PDF understanding.
 */
export async function processPdfFile(file: File, maxPages = 20): Promise<ProcessedPdfResult> {
  const arrayBuffer = await file.arrayBuffer();
  const sizeKB = Math.max(1, Math.round(arrayBuffer.byteLength / 1024));

  let extractedText = '';
  let pageCount = 0;

  try {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer.slice(0) });
    const pdf = await loadingTask.promise;
    pageCount = pdf.numPages;
    const limit = Math.min(pageCount, maxPages);

    const pages: string[] = [];
    for (let i = 1; i <= limit; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) {
        pages.push(`[第 ${i} 页]\n${pageText}`);
      }
    }
    extractedText = pages.join('\n\n');
    if (pageCount > limit) {
      extractedText += `\n\n（共 ${pageCount} 页，已自动提取前 ${limit} 页文本）`;
    }
  } catch {
    extractedText = '';
  }

  let dataUrl: string | undefined;
  if (arrayBuffer.byteLength <= 6 * 1024 * 1024) {
    dataUrl = await fileToDataUrl(file);
  }

  return { extractedText, pageCount, dataUrl, sizeKB };
}

export function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片读取失败，请尝试其他格式'));
    img.src = src;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}
