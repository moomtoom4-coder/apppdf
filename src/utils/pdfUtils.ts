import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ColorTonePreset, MergePageSizeMode } from '../types';
import { applyToneAndAdjustments } from './scanUtils';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export { pdfjsLib };

export function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const value = parseFloat((bytes / Math.pow(k, i)).toFixed(dm));
  return `${value} ${sizes[i]}`;
}

export function triggerFileDownload(data: Uint8Array | Blob, fileName: string, mimeType: string): void {
  const blob =
    data instanceof Blob
      ? data
      : new Blob([new Uint8Array(data)], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function getSafePdfRenderScale(
  baseWidth: number,
  baseHeight: number,
  requestedScale: number,
  maxDim = 4250,
  maxPixels = 14_500_000
): number {
  const safeW = Math.max(1, baseWidth);
  const safeH = Math.max(1, baseHeight);
  const byDim = maxDim / Math.max(safeW, safeH);
  const byArea = Math.sqrt(maxPixels / (safeW * safeH));
  return Math.max(0.5, Math.min(requestedScale, byDim, byArea));
}

export async function encodeImageForPdf(
  file: File,
  tonePreset: ColorTonePreset = 'normal'
): Promise<{ bytes: ArrayBuffer; type: 'image/png' | 'image/jpeg' }> {
  // Preserve original JPEG/PNG bytes untouched when no filter is requested
  if (tonePreset === 'normal' && (file.type === 'image/jpeg' || file.type === 'image/png')) {
    const bytes = await file.arrayBuffer();
    return { bytes, type: file.type };
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        if (!context) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Could not initialize 2D canvas context'));
          return;
        }

        const usePng = file.type === 'image/png' || (file.type === 'image/webp' && tonePreset === 'normal');
        if (!usePng) {
          context.fillStyle = '#FFFFFF';
          context.fillRect(0, 0, canvas.width, canvas.height);
        }
        context.drawImage(image, 0, 0);

        if (tonePreset !== 'normal') {
          applyToneAndAdjustments(canvas, { preset: tonePreset });
        }

        const outputMime: 'image/png' | 'image/jpeg' = usePng ? 'image/png' : 'image/jpeg';

        canvas.toBlob(
          async (blob) => {
            URL.revokeObjectURL(objectUrl);
            canvas.width = 0;
            canvas.height = 0;
            if (!blob) {
              reject(new Error('Image encoding failed'));
              return;
            }
            const buffer = await blob.arrayBuffer();
            resolve({ bytes: buffer, type: outputMime });
          },
          outputMime,
          0.97
        );
      } catch (error) {
        URL.revokeObjectURL(objectUrl);
        reject(error);
      }
    };

    image.onerror = (error) => {
      URL.revokeObjectURL(objectUrl);
      reject(error);
    };

    image.src = objectUrl;
  });
}

export async function replacePdfPageWithImage(
  pdfSource: Uint8Array | File,
  pageNum: number,
  editedBlob: Blob
): Promise<Uint8Array> {
  const srcBuffer =
    pdfSource instanceof File ? await pdfSource.arrayBuffer() : pdfSource.slice().buffer;
  const pdfDoc = await PDFDocument.load(srcBuffer);
  const imgBuffer = await editedBlob.arrayBuffer();
  const isPng = editedBlob.type === 'image/png';
  const embedded = isPng ? await pdfDoc.embedPng(imgBuffer) : await pdfDoc.embedJpg(imgBuffer);

  const pageIndex = Math.max(0, Math.min(pdfDoc.getPageCount() - 1, pageNum - 1));
  const origPage = pdfDoc.getPage(pageIndex);
  const { width: origW, height: origH } = origPage.getSize();

  const imgDims = embedded.scale(1);
  const nextHeight = (origW * imgDims.height) / Math.max(1, imgDims.width);
  const targetW = origW;
  const targetH = Math.abs(nextHeight - origH) < 2 ? origH : nextHeight;

  const newPage = pdfDoc.insertPage(pageIndex, [targetW, targetH]);
  newPage.drawImage(embedded, {
    x: 0,
    y: 0,
    width: targetW,
    height: targetH,
  });
  pdfDoc.removePage(pageIndex + 1);

  return pdfDoc.save({ useObjectStreams: true });
}

export async function createBlankPageFile(
  width = 1240,
  height = 1754
): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Blank page creation failed'))),
      'image/png'
    );
  });

  const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '-');
  return new File([blob], `blank_page_${stamp}.png`, { type: 'image/png' });
}

export function parsePageRange(
  rangeText: string,
  totalPages: number
): { indices: number[]; isValid: boolean } {
  const trimmed = rangeText.trim();
  if (!trimmed) {
    return {
      indices: Array.from({ length: totalPages }, (_, idx) => idx),
      isValid: true,
    };
  }

  const normalized = trimmed.replace(/[;។]+/g, ',');
  const tokens = normalized
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { indices: [], isValid: false };
  }

  const indices: number[] = [];

  for (const token of tokens) {
    const rangeMatch = token.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 1 ||
        end < 1 ||
        start > totalPages ||
        end > totalPages
      ) {
        return { indices: [], isValid: false };
      }
      if (start <= end) {
        for (let p = start; p <= end; p++) indices.push(p - 1);
      } else {
        for (let p = start; p >= end; p--) indices.push(p - 1);
      }
      continue;
    }

    if (/^\d+$/.test(token)) {
      const pageNum = Number(token);
      if (pageNum < 1 || pageNum > totalPages) {
        return { indices: [], isValid: false };
      }
      indices.push(pageNum - 1);
      continue;
    }

    return { indices: [], isValid: false };
  }

  return { indices, isValid: indices.length > 0 };
}

export async function mergePdfDocuments(
  inputs: Array<{ file: File; name: string; pageIndices: number[] }>,
  pageSizeMode: MergePageSizeMode,
  onProgress?: (currentIndex: number, total: number, fileName: string) => void
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const mergedPdf = await PDFDocument.create();
  let totalAddedPages = 0;

  for (let i = 0; i < inputs.length; i++) {
    const entry = inputs[i];
    if (entry.pageIndices.length === 0) continue;

    onProgress?.(i + 1, inputs.length, entry.name);

    let srcDoc: PDFDocument;
    try {
      const buffer = await entry.file.arrayBuffer();
      srcDoc = await PDFDocument.load(buffer);
    } catch {
      throw new Error(
        `មិនអាចបើកឯកសារ "${entry.name}" បានទេ (អាចជាប់ពាក្យសម្ងាត់ ឬខូចទ្រង់ទ្រាយ)`
      );
    }

    if (pageSizeMode === 'original') {
      const copiedPages = await mergedPdf.copyPages(srcDoc, entry.pageIndices);
      for (const page of copiedPages) {
        mergedPdf.addPage(page);
        totalAddedPages++;
      }
    } else {
      const srcPages = entry.pageIndices.map((idx) => srcDoc.getPage(idx));
      const embeddedPages = await mergedPdf.embedPages(srcPages);

      for (const embedded of embeddedPages) {
        const isLandscape = embedded.width > embedded.height;
        const targetW = isLandscape ? 841.89 : 595.28;
        const targetH = isLandscape ? 595.28 : 841.89;
        const scale = Math.min(
          targetW / Math.max(1, embedded.width),
          targetH / Math.max(1, embedded.height)
        );
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;
        const page = mergedPdf.addPage([targetW, targetH]);
        page.drawPage(embedded, {
          x: (targetW - drawW) / 2,
          y: (targetH - drawH) / 2,
          width: drawW,
          height: drawH,
        });
        totalAddedPages++;
      }
    }
  }

  const bytes = await mergedPdf.save({ useObjectStreams: true });
  return { bytes, pageCount: totalAddedPages };
}
