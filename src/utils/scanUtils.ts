import { ColorTonePreset, HighlightStroke, NormalizedPoint } from '../types';

export interface ColorToneOption {
  id: ColorTonePreset;
  label: string;
  shortLabel: string;
  description: string;
}

export const COLOR_TONE_OPTIONS: ColorToneOption[] = [
  {
    id: 'normal',
    label: 'ពណ៌ដើម (Original)',
    shortLabel: 'ពណ៌ដើម',
    description: 'រក្សាពណ៌ និងពន្លឺដើមទាំងស្រុង',
  },
  {
    id: 'vivid',
    label: 'ពណ៌ច្បាស់ (Vivid Clear)',
    shortLabel: 'ពណ៌ច្បាស់',
    description: 'បង្កើនភាពច្បាស់ ពណ៌ស្រស់ថ្លា និងពណ៌សស្អាត',
  },
  {
    id: 'magic-scan',
    label: 'Scan ពណ៌ច្បាស់ (Magic Scan)',
    shortLabel: 'Scan ពណ៌ច្បាស់',
    description: 'ជម្រះស្រមោលក្រដាស ឱ្យផ្ទៃសស្អាត តែរក្សាពណ៌ត្រា និងអក្សរច្បាស់',
  },
  {
    id: 'doc',
    label: 'អក្សរច្បាស់ (Text HD)',
    shortLabel: 'អក្សរច្បាស់',
    description: 'បង្កើនកម្រិតច្បាស់សម្រាប់ការអានឯកសារ និងសៀវភៅ',
  },
  {
    id: 'grayscale',
    label: 'ប្រផេះច្បាស់ (Grayscale HD)',
    shortLabel: 'ប្រផេះច្បាស់',
    description: 'ពណ៌ប្រផេះស្អាត គ្មានស្រមោល ស័ក្តិសមសម្រាប់ព្រីន',
  },
  {
    id: 'bw',
    label: 'ស-ខ្មៅច្បាស់ (B&W Scan)',
    shortLabel: 'ស-ខ្មៅច្បាស់',
    description: 'បំប្លែងជាឯកសារ ស-ខ្មៅ ច្បាស់ដូចម៉ាស៊ីនស្កែន',
  },
];

export const HIGHLIGHT_COLORS: Array<{ id: string; label: string; hex: string }> = [
  { id: 'yellow', label: 'លឿង', hex: '#FACC15' },
  { id: 'green', label: 'បៃតង', hex: '#4ADE80' },
  { id: 'pink', label: 'ផ្កាឈូក', hex: '#F472B6' },
  { id: 'blue', label: 'ខៀវ', hex: '#38BDF8' },
  { id: 'orange', label: 'ទឹកក្រូច', hex: '#FB923C' },
];

export const HIGHLIGHT_SIZES: Array<{ id: 'sm' | 'md' | 'lg'; label: string; ratio: number }> = [
  { id: 'sm', label: 'តូច', ratio: 0.022 },
  { id: 'md', label: 'មធ្យម', ratio: 0.038 },
  { id: 'lg', label: 'ធំ', ratio: 0.06 },
];

export interface ToneAdjustmentOptions {
  preset?: ColorTonePreset;
  brightness?: number; // 100 = neutral
  contrast?: number; // 100 = neutral
  saturation?: number; // 100 = neutral
  grayscale?: boolean;
}

function clampByte(val: number): number {
  return val < 0 ? 0 : val > 255 ? 255 : val | 0;
}

/**
 * Applies high-clarity color presets, adaptive paper-whitening scan filters,
 * and manual brightness/contrast/saturation adjustments via pixel manipulation
 * (works consistently across iOS Safari, Android Chrome, and Desktop).
 */
export function applyToneAndAdjustments(
  canvas: HTMLCanvasElement,
  options: ToneAdjustmentOptions
): void {
  const {
    preset = 'normal',
    brightness = 100,
    contrast = 100,
    saturation = 100,
    grayscale = false,
  } = options;

  const hasCustomSliders =
    brightness !== 100 || contrast !== 100 || saturation !== 100 || grayscale;

  if (preset === 'normal' && !hasCustomSliders) {
    return;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width === 0 || canvas.height === 0) return;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;
  const pixelCount = canvas.width * canvas.height;

  // Estimate luminance percentiles for adaptive scan presets
  let whitePoint = 255;
  let blackPoint = 0;
  let adaptiveThreshold = 132;

  if (preset === 'magic-scan' || preset === 'vivid' || preset === 'bw') {
    const hist = new Uint32Array(256);
    const step = Math.max(1, Math.floor(pixelCount / 16000));
    let sampled = 0;
    let lumaSum = 0;

    for (let i = 0; i < pixelCount; i += step) {
      const idx = i * 4;
      const lum = (data[idx] * 54 + data[idx + 1] * 183 + data[idx + 2] * 19) >> 8;
      hist[lum]++;
      lumaSum += lum;
      sampled++;
    }

    if (sampled > 0) {
      const meanLum = lumaSum / sampled;
      adaptiveThreshold = Math.max(85, Math.min(185, meanLum * 0.86));

      let acc = 0;
      const lowTarget = sampled * 0.02;
      const highTarget = sampled * (preset === 'magic-scan' ? 0.82 : 0.94);

      for (let b = 0; b < 256; b++) {
        acc += hist[b];
        if (acc >= lowTarget) {
          blackPoint = b;
          break;
        }
      }

      acc = 0;
      for (let b = 0; b < 256; b++) {
        acc += hist[b];
        if (acc >= highTarget) {
          whitePoint = b;
          break;
        }
      }

      if (preset === 'magic-scan') {
        blackPoint = Math.min(blackPoint, 48);
        whitePoint = Math.max(165, whitePoint);
      } else if (preset === 'vivid') {
        blackPoint = Math.min(blackPoint, 28);
        whitePoint = Math.max(210, whitePoint);
      }
    }
  }

  const brightMul = brightness / 100;
  const contrastFactor = contrast / 100;
  const satFactor = grayscale ? 0 : saturation / 100;
  const whiteSpan = Math.max(40, whitePoint - blackPoint);

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (preset === 'vivid') {
      // Stretch range gently, boost micro-contrast and color richness
      r = ((r - blackPoint) * 255) / whiteSpan;
      g = ((g - blackPoint) * 255) / whiteSpan;
      b = ((b - blackPoint) * 255) / whiteSpan;

      r = (r - 128) * 1.18 + 132;
      g = (g - 128) * 1.18 + 132;
      b = (b - 128) * 1.18 + 132;

      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = luma + (r - luma) * 1.24;
      g = luma + (g - luma) * 1.24;
      b = luma + (b - luma) * 1.24;
    } else if (preset === 'magic-scan') {
      // Normalize uneven paper lighting to crisp white while preserving ink & stamps
      r = ((r - blackPoint) * 255) / whiteSpan;
      g = ((g - blackPoint) * 255) / whiteSpan;
      b = ((b - blackPoint) * 255) / whiteSpan;

      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (luma > 188) {
        // Softly whiten near-white paper grain without erasing light colored ink
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        if (chroma < 26) {
          const pull = Math.min(1, (luma - 188) / 48);
          r = r + (255 - r) * pull;
          g = g + (255 - g) * pull;
          b = b + (255 - b) * pull;
        }
      } else {
        // Sharpen mid/dark ink and boost chroma
        r = (r - 128) * 1.24 + 124;
        g = (g - 128) * 1.24 + 124;
        b = (b - 128) * 1.24 + 124;
        const l2 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = l2 + (r - l2) * 1.3;
        g = l2 + (g - l2) * 1.3;
        b = l2 + (b - l2) * 1.3;
      }
    } else if (preset === 'doc') {
      r = (r - 128) * 1.32 + 136;
      g = (g - 128) * 1.32 + 136;
      b = (b - 128) * 1.32 + 136;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = luma + (r - luma) * 1.08;
      g = luma + (g - luma) * 1.08;
      b = luma + (b - luma) * 1.08;
    } else if (preset === 'grayscale') {
      let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      luma = (luma - 128) * 1.28 + 138;
      if (luma > 218) luma = 255;
      r = g = b = luma;
    } else if (preset === 'bw') {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      // Smooth anti-aliased high-slope threshold preserves Khmer subscripts cleanly
      const diff = luma - adaptiveThreshold;
      let val: number;
      if (diff <= -20) {
        val = 10;
      } else if (diff >= 16) {
        val = 255;
      } else {
        const t = (diff + 20) / 36;
        val = 10 + t * t * (3 - 2 * t) * 245;
      }
      r = g = b = val;
    }

    // Apply user fine-tuning sliders
    if (hasCustomSliders) {
      r *= brightMul;
      g *= brightMul;
      b *= brightMul;

      r = (r - 128) * contrastFactor + 128;
      g = (g - 128) * contrastFactor + 128;
      b = (b - 128) * contrastFactor + 128;

      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = luma + (r - luma) * satFactor;
      g = luma + (g - luma) * satFactor;
      b = luma + (b - luma) * satFactor;
    }

    data[i] = clampByte(r);
    data[i + 1] = clampByte(g);
    data[i + 2] = clampByte(b);
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Renders highlighter strokes onto a target canvas using a dedicated stroke layer
 * blended with 'multiply' so underlying text remains crisp black.
 */
export function renderHighlightStrokes(
  targetCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokes: HighlightStroke[]
): void {
  if (strokes.length === 0 || width <= 0 || height <= 0) return;

  const baseDim = Math.min(width, height);
  const layer = document.createElement('canvas');
  layer.width = width;
  layer.height = height;
  const lCtx = layer.getContext('2d');
  if (!lCtx) return;

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;

    lCtx.clearRect(0, 0, width, height);
    lCtx.strokeStyle = stroke.color;
    lCtx.fillStyle = stroke.color;
    lCtx.lineCap = 'round';
    lCtx.lineJoin = 'round';
    const lineWidth = Math.max(4, stroke.sizeRatio * baseDim);
    lCtx.lineWidth = lineWidth;

    const pts =
      stroke.straight && stroke.points.length >= 2
        ? [stroke.points[0], stroke.points[stroke.points.length - 1]]
        : stroke.points;

    if (pts.length === 1) {
      lCtx.beginPath();
      lCtx.arc(pts[0].x * width, pts[0].y * height, lineWidth / 2, 0, Math.PI * 2);
      lCtx.fill();
    } else {
      lCtx.beginPath();
      lCtx.moveTo(pts[0].x * width, pts[0].y * height);
      for (let i = 1; i < pts.length; i++) {
        lCtx.lineTo(pts[i].x * width, pts[i].y * height);
      }
      lCtx.stroke();
    }

    targetCtx.save();
    targetCtx.globalAlpha = 0.52;
    targetCtx.globalCompositeOperation = 'multiply';
    targetCtx.drawImage(layer, 0, 0);
    targetCtx.restore();
  }
}

/**
 * Solves 8x8 linear system Ax = b via Gaussian elimination with partial pivoting.
 */
function solveLinear8(A: number[][], b: number[]): number[] {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }

    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-10) continue;

    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

function computeHomography(
  srcPts: Array<[number, number]>,
  dstPts: Array<[number, number]>
): number[] {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const [x, y] = srcPts[i];
    const [u, v] = dstPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const h = solveLinear8(A, b);
  return [...h, 1];
}

/**
 * Performs 4-corner perspective warp (document straightening) from a source canvas
 * onto a new straightened output canvas using inverse homography + bilinear sampling.
 */
export function perspectiveWarpCanvas(
  srcCanvas: HTMLCanvasElement,
  corners: [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint],
  maxOutputDim = 2000
): HTMLCanvasElement {
  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;

  const tl: [number, number] = [corners[0].x * srcW, corners[0].y * srcH];
  const tr: [number, number] = [corners[1].x * srcW, corners[1].y * srcH];
  const br: [number, number] = [corners[2].x * srcW, corners[2].y * srcH];
  const bl: [number, number] = [corners[3].x * srcW, corners[3].y * srcH];

  const dist = (p1: [number, number], p2: [number, number]) =>
    Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);

  const widthTop = dist(tl, tr);
  const widthBottom = dist(bl, br);
  const heightLeft = dist(tl, bl);
  const heightRight = dist(tr, br);

  let outW = Math.max(16, Math.round(Math.max(widthTop, widthBottom)));
  let outH = Math.max(16, Math.round(Math.max(heightLeft, heightRight)));

  const scale = Math.min(1, maxOutputDim / Math.max(outW, outH));
  outW = Math.max(16, Math.round(outW * scale));
  outH = Math.max(16, Math.round(outH * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;

  const srcCtx = srcCanvas.getContext('2d');
  const outCtx = outCanvas.getContext('2d');
  if (!srcCtx || !outCtx) return outCanvas;

  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;
  const outImg = outCtx.createImageData(outW, outH);
  const outData = outImg.data;

  // Inverse homography: destination rectangle corners -> source quad corners
  const H = computeHomography(
    [
      [0, 0],
      [outW - 1, 0],
      [outW - 1, outH - 1],
      [0, outH - 1],
    ],
    [tl, tr, br, bl]
  );

  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;
  const maxX = srcW - 1;
  const maxY = srcH - 1;

  for (let y = 0; y < outH; y++) {
    const rowBaseX = h1 * y + h2;
    const rowBaseY = h4 * y + h5;
    const rowBaseW = h7 * y + h8;

    for (let x = 0; x < outW; x++) {
      const denom = h6 * x + rowBaseW;
      const sx = (h0 * x + rowBaseX) / denom;
      const sy = (h3 * x + rowBaseY) / denom;

      const clampedX = sx < 0 ? 0 : sx > maxX ? maxX : sx;
      const clampedY = sy < 0 ? 0 : sy > maxY ? maxY : sy;

      const x0 = clampedX | 0;
      const y0 = clampedY | 0;
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const y1 = y0 < maxY ? y0 + 1 : y0;

      const fx = clampedX - x0;
      const fy = clampedY - y0;
      const ifx = 1 - fx;
      const ify = 1 - fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const w00 = ifx * ify;
      const w10 = fx * ify;
      const w01 = ifx * fy;
      const w11 = fx * fy;

      const outIdx = (y * outW + x) * 4;
      outData[outIdx] =
        srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
      outData[outIdx + 1] =
        srcData[i00 + 1] * w00 +
        srcData[i10 + 1] * w10 +
        srcData[i01 + 1] * w01 +
        srcData[i11 + 1] * w11;
      outData[outIdx + 2] =
        srcData[i00 + 2] * w00 +
        srcData[i10 + 2] * w10 +
        srcData[i01 + 2] * w01 +
        srcData[i11 + 2] * w11;
      outData[outIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}
