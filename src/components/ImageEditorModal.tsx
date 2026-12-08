import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { ToastType } from '../types';

export interface EditedImageOutput {
  blob: Blob;
  file: File;
  url: string;
  fileName: string;
  size: number;
}

interface ImageEditorModalProps {
  imageUrl: string;
  fileName: string;
  mimeType?: string;
  allowReplace?: boolean;
  onSave: (output: EditedImageOutput) => void;
  onReplace?: (file: File) => void;
  onClose: () => void;
  onNotify: (message: string, type?: ToastType) => void;
}

interface CropRect {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  w: number; // 0..1 normalized
  h: number; // 0..1 normalized
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | null;

export function ImageEditorModal({
  imageUrl,
  fileName,
  mimeType = 'image/jpeg',
  allowReplace = true,
  onSave,
  onReplace,
  onClose,
  onNotify,
}: ImageEditorModalProps) {
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [rotation, setRotation] = useState<number>(0); // 0, 90, 180, 270
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const [saturation, setSaturation] = useState<number>(100);
  const [grayscale, setGrayscale] = useState<boolean>(false);

  const [activeTool, setActiveTool] = useState<'transform' | 'crop' | 'adjust'>('transform');
  const [cropRect, setCropRect] = useState<CropRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const dragStateRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    initialCrop: CropRect;
  }>({
    handle: null,
    startX: 0,
    startY: 0,
    initialCrop: { x: 0, y: 0, w: 1, h: 1 },
  });

  // Load source image
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setSourceImg(img);
    img.onerror = () => onNotify('មិនអាចផ្ទុករូបភាពសម្រាប់កែសម្រួលបានទេ', 'error');
    img.src = imageUrl;
  }, [imageUrl, onNotify]);

  // Draw transformed preview onto canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !sourceImg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isQuarterTurn = rotation === 90 || rotation === 270;
    const rawW = isQuarterTurn ? sourceImg.height : sourceImg.width;
    const rawH = isQuarterTurn ? sourceImg.width : sourceImg.height;

    const maxDim = 1000;
    const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
    canvas.width = Math.max(1, Math.round(rawW * scale));
    canvas.height = Math.max(1, Math.round(rawH * scale));

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${
      grayscale ? 0 : saturation
    }%)`;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);

    const drawW = sourceImg.width * scale;
    const drawH = sourceImg.height * scale;
    ctx.drawImage(sourceImg, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }, [sourceImg, rotation, flipH, flipV, brightness, contrast, saturation, grayscale]);

  const applyPreset = (preset: 'normal' | 'doc' | 'bw') => {
    if (preset === 'normal') {
      setBrightness(100);
      setContrast(100);
      setSaturation(100);
      setGrayscale(false);
    } else if (preset === 'doc') {
      setBrightness(108);
      setContrast(132);
      setSaturation(105);
      setGrayscale(false);
    } else {
      setBrightness(112);
      setContrast(145);
      setSaturation(0);
      setGrayscale(true);
    }
  };

  const applyAspectCrop = (ratio: number | null) => {
    if (ratio === null) {
      setCropRect({ x: 0, y: 0, w: 1, h: 1 });
      return;
    }
    const canvas = previewCanvasRef.current;
    const currentAspect = canvas ? canvas.width / canvas.height : 1;
    let w = 0.85;
    let h = (w * currentAspect) / ratio;
    if (h > 0.85) {
      h = 0.85;
      w = (h * ratio) / currentAspect;
    }
    setCropRect({
      x: (1 - w) / 2,
      y: (1 - h) / 2,
      w,
      h,
    });
  };

  const handleResetAll = () => {
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setGrayscale(false);
    setCropRect({ x: 0, y: 0, w: 1, h: 1 });
  };

  const startDrag = (e: React.PointerEvent, handle: DragHandle) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      initialCrop: { ...cropRect },
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const state = dragStateRef.current;
    const stage = stageRef.current;
    if (!state.handle || !stage) return;

    const rect = stage.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dx = (e.clientX - state.startX) / rect.width;
    const dy = (e.clientY - state.startY) / rect.height;
    const minSize = 0.12;
    const init = state.initialCrop;

    if (state.handle === 'move') {
      const nextX = Math.max(0, Math.min(1 - init.w, init.x + dx));
      const nextY = Math.max(0, Math.min(1 - init.h, init.y + dy));
      setCropRect({ ...init, x: nextX, y: nextY });
      return;
    }

    let { x, y, w, h } = init;

    if (state.handle === 'nw') {
      const newX = Math.max(0, Math.min(init.x + init.w - minSize, init.x + dx));
      const newY = Math.max(0, Math.min(init.y + init.h - minSize, init.y + dy));
      w = init.x + init.w - newX;
      h = init.y + init.h - newY;
      x = newX;
      y = newY;
    } else if (state.handle === 'ne') {
      const newY = Math.max(0, Math.min(init.y + init.h - minSize, init.y + dy));
      w = Math.max(minSize, Math.min(1 - init.x, init.w + dx));
      h = init.y + init.h - newY;
      y = newY;
    } else if (state.handle === 'sw') {
      const newX = Math.max(0, Math.min(init.x + init.w - minSize, init.x + dx));
      w = init.x + init.w - newX;
      h = Math.max(minSize, Math.min(1 - init.y, init.h + dy));
      x = newX;
    } else if (state.handle === 'se') {
      w = Math.max(minSize, Math.min(1 - init.x, init.w + dx));
      h = Math.max(minSize, Math.min(1 - init.y, init.h + dy));
    }

    setCropRect({ x, y, w, h });
  };

  const endDrag = () => {
    dragStateRef.current.handle = null;
  };

  const handleSave = async () => {
    if (!sourceImg || isSaving) return;
    setIsSaving(true);

    try {
      const isQuarterTurn = rotation === 90 || rotation === 270;
      const fullW = isQuarterTurn ? sourceImg.height : sourceImg.width;
      const fullH = isQuarterTurn ? sourceImg.width : sourceImg.height;

      // Step 1: Full-resolution transform + filter canvas
      const fullCanvas = document.createElement('canvas');
      fullCanvas.width = fullW;
      fullCanvas.height = fullH;
      const fullCtx = fullCanvas.getContext('2d');
      if (!fullCtx) throw new Error('2D context unavailable');

      fullCtx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${
        grayscale ? 0 : saturation
      }%)`;
      fullCtx.translate(fullW / 2, fullH / 2);
      fullCtx.rotate((rotation * Math.PI) / 180);
      fullCtx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      fullCtx.drawImage(sourceImg, -sourceImg.width / 2, -sourceImg.height / 2);

      // Step 2: Crop onto final canvas
      const cropX = Math.round(cropRect.x * fullW);
      const cropY = Math.round(cropRect.y * fullH);
      const cropW = Math.max(1, Math.round(cropRect.w * fullW));
      const cropH = Math.max(1, Math.round(cropRect.h * fullH));

      const outCanvas = document.createElement('canvas');
      outCanvas.width = cropW;
      outCanvas.height = cropH;
      const outCtx = outCanvas.getContext('2d');
      if (!outCtx) throw new Error('2D context unavailable');

      const outMime = mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
      if (outMime === 'image/jpeg') {
        outCtx.fillStyle = '#FFFFFF';
        outCtx.fillRect(0, 0, cropW, cropH);
      }

      outCtx.drawImage(fullCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

      const blob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to export edited image'))),
          outMime,
          0.93
        );
      });

      const editedFile = new File([blob], fileName, { type: outMime });
      const url = URL.createObjectURL(blob);

      onSave({
        blob,
        file: editedFile,
        url,
        fileName,
        size: blob.size,
      });
      onNotify('បានរក្សាទុកការកែសម្រួលរូបភាព!', 'success');
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការរក្សាទុកការកែសម្រួលរូបភាព!', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="កែសម្រួលរូបភាព"
      className="fixed inset-0 z-50 bg-slate-950/95 text-white flex flex-col"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-bold truncate">កែសម្រួលរូបភាព</h3>
          <p className="text-xs text-slate-400 truncate">{fileName}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {allowReplace && onReplace && (
            <>
              <input
                ref={replaceInputRef}
                type="file"
                accept="image/jpeg, image/png, image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onReplace(file);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => replaceInputRef.current?.click()}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">ផ្លាស់ប្តូររូប</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleResetAll}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">កំណត់ឡើងវិញ</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="បិទ"
            className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Canvas Preview Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden select-none">
        <div
          ref={stageRef}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="relative inline-flex items-center justify-center max-w-full max-h-full touch-none"
        >
          <canvas
            ref={previewCanvasRef}
            className="max-w-full max-h-[55vh] sm:max-h-[62vh] object-contain rounded shadow-lg bg-slate-900"
          />

          {/* Interactive Crop Overlay */}
          {activeTool === 'crop' && (
            <div className="absolute inset-0">
              {/* Dimmed exterior */}
              <div
                style={{
                  left: `${cropRect.x * 100}%`,
                  top: `${cropRect.y * 100}%`,
                  width: `${cropRect.w * 100}%`,
                  height: `${cropRect.h * 100}%`,
                  boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.65)',
                }}
                onPointerDown={(e) => startDrag(e, 'move')}
                className="absolute border-2 border-blue-400 cursor-move"
              >
                {/* Rule of thirds grid */}
                <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">
                  <div className="border-r border-b border-white/25" />
                  <div className="border-r border-b border-white/25" />
                  <div className="border-b border-white/25" />
                  <div className="border-r border-b border-white/25" />
                  <div className="border-r border-b border-white/25" />
                  <div className="border-b border-white/25" />
                  <div className="border-r border-white/25" />
                  <div className="border-r border-white/25" />
                  <div />
                </div>

                {/* Corner Handles */}
                <button
                  type="button"
                  aria-label="កែជ្រុងលើឆ្វេង"
                  onPointerDown={(e) => startDrag(e, 'nw')}
                  className="absolute -top-2.5 -left-2.5 w-6 h-6 rounded-full bg-blue-500 border-2 border-white shadow cursor-nwse-resize"
                />
                <button
                  type="button"
                  aria-label="កែជ្រុងលើស្តាំ"
                  onPointerDown={(e) => startDrag(e, 'ne')}
                  className="absolute -top-2.5 -right-2.5 w-6 h-6 rounded-full bg-blue-500 border-2 border-white shadow cursor-nesw-resize"
                />
                <button
                  type="button"
                  aria-label="កែជ្រុងក្រោមឆ្វេង"
                  onPointerDown={(e) => startDrag(e, 'sw')}
                  className="absolute -bottom-2.5 -left-2.5 w-6 h-6 rounded-full bg-blue-500 border-2 border-white shadow cursor-nesw-resize"
                />
                <button
                  type="button"
                  aria-label="កែជ្រុងក្រោមស្តាំ"
                  onPointerDown={(e) => startDrag(e, 'se')}
                  className="absolute -bottom-2.5 -right-2.5 w-6 h-6 rounded-full bg-blue-500 border-2 border-white shadow cursor-nwse-resize"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Editor Controls Footer */}
      <div className="bg-slate-900 border-t border-slate-800 px-4 py-3 space-y-3 shrink-0 pb-safe">
        {/* Tool Mode Tabs */}
        <div className="flex items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTool('transform')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              activeTool === 'transform'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>បង្វិល &amp; ត្រឡប់</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('crop')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              activeTool === 'crop'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Crop className="w-3.5 h-3.5" />
            <span>កាត់រូប (Crop)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('adjust')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              activeTool === 'adjust'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>ពន្លឺ &amp; ពណ៌</span>
          </button>
        </div>

        {/* Active Tool Panel */}
        {activeTool === 'transform' && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setRotation((r) => (r + 270) % 360)}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-4 h-4" />
              <span>បង្វិលឆ្វេង 90°</span>
            </button>
            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RotateCw className="w-4 h-4" />
              <span>បង្វិលស្តាំ 90°</span>
            </button>
            <button
              type="button"
              onClick={() => setFlipH((v) => !v)}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${
                flipH ? 'bg-blue-600 text-white' : 'bg-slate-800 hover:bg-slate-700'
              }`}
            >
              <FlipHorizontal2 className="w-4 h-4" />
              <span>ត្រឡប់ផ្ដេក</span>
            </button>
            <button
              type="button"
              onClick={() => setFlipV((v) => !v)}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${
                flipV ? 'bg-blue-600 text-white' : 'bg-slate-800 hover:bg-slate-700'
              }`}
            >
              <FlipVertical2 className="w-4 h-4" />
              <span>ត្រឡប់បញ្ឈរ</span>
            </button>
          </div>
        )}

        {activeTool === 'crop' && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => applyAspectCrop(null)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
            >
              ទំហំដើម (Full)
            </button>
            <button
              type="button"
              onClick={() => applyAspectCrop(210 / 297)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
            >
              ក្រដាស A4
            </button>
            <button
              type="button"
              onClick={() => applyAspectCrop(1)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
            >
              1:1 ការ៉េ
            </button>
            <button
              type="button"
              onClick={() => applyAspectCrop(4 / 3)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
            >
              4:3
            </button>
            <button
              type="button"
              onClick={() => applyAspectCrop(16 / 9)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
            >
              16:9
            </button>
          </div>
        )}

        {activeTool === 'adjust' && (
          <div className="max-w-xl mx-auto space-y-2.5">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => applyPreset('normal')}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
              >
                ពណ៌ដើម
              </button>
              <button
                type="button"
                onClick={() => applyPreset('doc')}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
              >
                ឯកសារច្បាស់ (Scan)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('bw')}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
              >
                ស-ខ្មៅ (B&amp;W)
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="flex items-center gap-2">
                <span className="w-16 text-slate-300 shrink-0">ពន្លឺ</span>
                <input
                  type="range"
                  min={50}
                  max={160}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-blue-500"
                />
                <span className="w-10 text-right tabular-nums text-slate-400">{brightness}%</span>
              </label>
              <label className="flex items-center gap-2">
                <span className="w-16 text-slate-300 shrink-0">កម្រិតច្បាស់</span>
                <input
                  type="range"
                  min={50}
                  max={180}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full accent-blue-500"
                />
                <span className="w-10 text-right tabular-nums text-slate-400">{contrast}%</span>
              </label>
              <label className="flex items-center gap-2">
                <span className="w-16 text-slate-300 shrink-0">ដិតពណ៌</span>
                <input
                  type="range"
                  min={0}
                  max={160}
                  disabled={grayscale}
                  value={grayscale ? 0 : saturation}
                  onChange={(e) => {
                    setGrayscale(false);
                    setSaturation(Number(e.target.value));
                  }}
                  className="w-full accent-blue-500"
                />
                <span className="w-10 text-right tabular-nums text-slate-400">
                  {grayscale ? 0 : saturation}%
                </span>
              </label>
            </div>
          </div>
        )}

        {/* Save / Cancel Row */}
        <div className="max-w-xl mx-auto flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold"
          >
            បោះបង់
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>កំពុងរក្សាទុក...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>រក្សាទុកការកែសម្រួល</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
