import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Highlighter,
  Loader2,
  Minus,
  Move,
  PenTool,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ColorTonePreset,
  HighlightStroke,
  NormalizedPoint,
  ToastType,
} from '../types';
import {
  applyToneAndAdjustments,
  COLOR_TONE_OPTIONS,
  HIGHLIGHT_COLORS,
  HIGHLIGHT_SIZES,
  perspectiveWarpCanvas,
  renderHighlightStrokes,
} from '../utils/scanUtils';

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
  initialTool?: 'transform' | 'crop' | 'highlight' | 'adjust';
  onSave: (output: EditedImageOutput) => void;
  onReplace?: (file: File) => void;
  onClose: () => void;
  onNotify: (message: string, type?: ToastType) => void;
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | null;
type QuadCornerIndex = 0 | 1 | 2 | 3 | null;

const DEFAULT_QUAD: [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint] = [
  { x: 0.06, y: 0.06 },
  { x: 0.94, y: 0.06 },
  { x: 0.94, y: 0.94 },
  { x: 0.06, y: 0.94 },
];

export function ImageEditorModal({
  imageUrl,
  fileName,
  mimeType = 'image/jpeg',
  allowReplace = true,
  initialTool = 'transform',
  onSave,
  onReplace,
  onClose,
  onNotify,
}: ImageEditorModalProps) {
  const [originalImg, setOriginalImg] = useState<HTMLImageElement | null>(null);
  const [workingImg, setWorkingImg] = useState<HTMLImageElement | null>(null);

  const [rotation, setRotation] = useState<number>(0);
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);

  const [tonePreset, setTonePreset] = useState<ColorTonePreset>('normal');
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const [saturation, setSaturation] = useState<number>(100);
  const [grayscale, setGrayscale] = useState<boolean>(false);

  const [activeTool, setActiveTool] = useState<'transform' | 'crop' | 'highlight' | 'adjust'>(
    initialTool
  );
  const [cropSubMode, setCropSubMode] = useState<'rect' | 'perspective'>('rect');
  const [cropRect, setCropRect] = useState<CropRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [scanQuad, setScanQuad] = useState<
    [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint]
  >(DEFAULT_QUAD);
  const [isStraightened, setIsStraightened] = useState<boolean>(false);

  // Highlight tool states
  const [strokes, setStrokes] = useState<HighlightStroke[]>([]);
  const [activeStroke, setActiveStroke] = useState<HighlightStroke | null>(null);
  const [highlightColor, setHighlightColor] = useState<string>(HIGHLIGHT_COLORS[0].hex);
  const [highlightSizeRatio, setHighlightSizeRatio] = useState<number>(HIGHLIGHT_SIZES[1].ratio);
  const [straightHighlight, setStraightHighlight] = useState<boolean>(false);

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [editorZoom, setEditorZoom] = useState<number>(1);
  const [editorOffset, setEditorOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panMode, setPanMode] = useState<boolean>(false);

  const stageOuterRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseProcessedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const strokesRef = useRef<HighlightStroke[]>([]);
  strokesRef.current = strokes;
  const activeStrokeRef = useRef<HighlightStroke | null>(null);
  activeStrokeRef.current = activeStroke;
  const panDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchZoomRef = useRef<{
    startDist: number;
    startScale: number;
    prevMid: { x: number; y: number };
  } | null>(null);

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

  const quadDragRef = useRef<QuadCornerIndex>(null);
  const drawingRef = useRef<boolean>(false);

  // Load source image
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setOriginalImg(img);
      setWorkingImg(img);
    };
    img.onerror = () => onNotify('មិនអាចផ្ទុករូបភាពសម្រាប់កែសម្រួលបានទេ', 'error');
    img.src = imageUrl;
  }, [imageUrl, onNotify]);

  // Helper to composite cached base canvas + highlight strokes onto preview canvas
  const compositePreview = useCallback(
    (strokeList: HighlightStroke[], liveStroke: HighlightStroke | null) => {
      const preview = previewCanvasRef.current;
      const base = baseProcessedCanvasRef.current;
      if (!preview || !base) return;

      if (preview.width !== base.width || preview.height !== base.height) {
        preview.width = base.width;
        preview.height = base.height;
      }

      const ctx = preview.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, preview.width, preview.height);
      ctx.drawImage(base, 0, 0);

      const all = liveStroke ? [...strokeList, liveStroke] : strokeList;
      if (all.length > 0) {
        renderHighlightStrokes(ctx, preview.width, preview.height, all);
      }
    },
    []
  );

  // Build cached tone-processed base preview canvas when transform/tone changes
  useEffect(() => {
    if (!workingImg) return;

    const isQuarterTurn = rotation === 90 || rotation === 270;
    const rawW = isQuarterTurn ? workingImg.height : workingImg.width;
    const rawH = isQuarterTurn ? workingImg.width : workingImg.height;

    const hasPixelFilters =
      tonePreset !== 'normal' ||
      brightness !== 100 ||
      contrast !== 100 ||
      saturation !== 100 ||
      grayscale;
    const maxDim = hasPixelFilters ? 2000 : 3200;
    const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
    const targetW = Math.max(1, Math.round(rawW * scale));
    const targetH = Math.max(1, Math.round(rawH * scale));

    const offscreen = baseProcessedCanvasRef.current || document.createElement('canvas');
    offscreen.width = targetW;
    offscreen.height = targetH;
    baseProcessedCanvasRef.current = offscreen;

    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, targetW, targetH);
    ctx.save();
    ctx.translate(targetW / 2, targetH / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);

    const drawW = workingImg.width * scale;
    const drawH = workingImg.height * scale;
    ctx.drawImage(workingImg, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    applyToneAndAdjustments(offscreen, {
      preset: tonePreset,
      brightness,
      contrast,
      saturation,
      grayscale,
    });

    compositePreview(strokesRef.current, activeStrokeRef.current);
  }, [
    workingImg,
    rotation,
    flipH,
    flipV,
    tonePreset,
    brightness,
    contrast,
    saturation,
    grayscale,
    compositePreview,
  ]);

  // Fast re-composite when only highlight strokes update
  useEffect(() => {
    compositePreview(strokes, activeStroke);
  }, [strokes, activeStroke, compositePreview]);

  const applyPreset = (preset: ColorTonePreset) => {
    setTonePreset(preset);
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setGrayscale(preset === 'grayscale' || preset === 'bw');
  };

  const applyAspectCrop = (ratio: number | null) => {
    setCropSubMode('rect');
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

  const handleApplyPerspectiveStraighten = () => {
    if (!workingImg) return;
    const isQuarterTurn = rotation === 90 || rotation === 270;
    const rawW = isQuarterTurn ? workingImg.height : workingImg.width;
    const rawH = isQuarterTurn ? workingImg.width : workingImg.height;

    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = rawW;
    tempCanvas.height = rawH;
    const tCtx = tempCanvas.getContext('2d');
    if (!tCtx) return;

    tCtx.translate(rawW / 2, rawH / 2);
    tCtx.rotate((rotation * Math.PI) / 180);
    tCtx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    tCtx.drawImage(workingImg, -workingImg.width / 2, -workingImg.height / 2);

    const warpedCanvas = perspectiveWarpCanvas(tempCanvas, scanQuad, 3200);
    const dataUrl = warpedCanvas.toDataURL('image/png');
    const warpedImg = new Image();
    warpedImg.onload = () => {
      setWorkingImg(warpedImg);
      setRotation(0);
      setFlipH(false);
      setFlipV(false);
      setCropRect({ x: 0, y: 0, w: 1, h: 1 });
      setScanQuad(DEFAULT_QUAD);
      setStrokes([]);
      setIsStraightened(true);
      setCropSubMode('rect');
      if (tonePreset === 'normal') {
        setTonePreset('magic-scan');
      }
      onNotify('បានតម្រង់ជ្រុងឯកសារ Scan រួចរាល់!', 'success');
    };
    warpedImg.src = dataUrl;
  };

  const handleResetAll = () => {
    if (originalImg) {
      setWorkingImg(originalImg);
    }
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setTonePreset('normal');
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setGrayscale(false);
    setCropRect({ x: 0, y: 0, w: 1, h: 1 });
    setScanQuad(DEFAULT_QUAD);
    setStrokes([]);
    setActiveStroke(null);
    setIsStraightened(false);
    setEditorZoom(1);
    setEditorOffset({ x: 0, y: 0 });
    setPanMode(false);
  };

  // Crop handle drag
  const startCropDrag = (e: React.PointerEvent, handle: DragHandle) => {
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

  // Quad corner drag
  const startQuadDrag = (e: React.PointerEvent, index: QuadCornerIndex) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    quadDragRef.current = index;
  };

  // Highlight pointer drawing
  const getNormalizedCanvasPoint = (e: React.PointerEvent): NormalizedPoint | null => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const clampEditorOffset = (nextScale: number, raw: { x: number; y: number }) => {
    const outer = stageOuterRef.current;
    const canvas = previewCanvasRef.current;
    if (!outer || !canvas) return nextScale <= 1.001 ? { x: 0, y: 0 } : raw;
    const oRect = outer.getBoundingClientRect();
    const cw = canvas.offsetWidth || oRect.width * 0.8;
    const ch = canvas.offsetHeight || oRect.height * 0.8;
    const maxX = cw * nextScale > oRect.width ? (cw * nextScale - oRect.width) / 2 + 40 : 0;
    const maxY = ch * nextScale > oRect.height ? (ch * nextScale - oRect.height) / 2 + 40 : 0;
    return {
      x: Math.max(-maxX, Math.min(maxX, raw.x)),
      y: Math.max(-maxY, Math.min(maxY, raw.y)),
    };
  };

  const updateEditorZoom = (nextScale: number, nextOffsetOverride?: { x: number; y: number }) => {
    const clamped = Math.max(0.5, Math.min(5, Number(nextScale.toFixed(2))));
    setEditorZoom(clamped);
    if (clamped <= 1.001) {
      setEditorOffset({ x: 0, y: 0 });
      setPanMode(false);
    } else {
      setEditorOffset((prev) => clampEditorOffset(clamped, nextOffsetOverride ?? prev));
    }
  };

  const handleOuterPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-zoom-toolbar="true"]')) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointersRef.current.size === 2) {
      // Cancel single-finger actions so 2-finger pinch never triggers accidental highlight/crop
      panDragRef.current.active = false;
      dragStateRef.current.handle = null;
      quadDragRef.current = null;
      drawingRef.current = false;
      setActiveStroke(null);

      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchZoomRef.current = {
        startDist: Math.max(1, dist),
        startScale: editorZoom,
        prevMid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
      };
    }
  };

  const handleOuterPointerMoveCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && pinchZoomRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };

      const targetScale = Math.max(
        0.5,
        Math.min(5, pinchZoomRef.current.startScale * (dist / pinchZoomRef.current.startDist))
      );
      const outer = stageOuterRef.current;
      if (outer) {
        const rect = outer.getBoundingClientRect();
        const rx = mid.x - (rect.left + rect.width / 2);
        const ry = mid.y - (rect.top + rect.height / 2);
        const lx = (rx - editorOffset.x) / editorZoom;
        const ly = (ry - editorOffset.y) / editorZoom;
        const panDx = mid.x - pinchZoomRef.current.prevMid.x;
        const panDy = mid.y - pinchZoomRef.current.prevMid.y;
        pinchZoomRef.current.prevMid = mid;
        updateEditorZoom(targetScale, {
          x: rx - lx * targetScale + panDx,
          y: ry - ly * targetScale + panDy,
        });
      } else {
        updateEditorZoom(targetScale);
      }
    }
  };

  const handleOuterPointerUpCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchZoomRef.current = null;
    }
  };

  const canPanWithDrag =
    editorZoom > 1.01 && (panMode || activeTool === 'transform' || activeTool === 'adjust');

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (activePointersRef.current.size >= 2) return;
    if (canPanWithDrag) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      panDragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: editorOffset.x,
        origY: editorOffset.y,
      };
      return;
    }

    if (activeTool !== 'highlight') return;
    const pt = getNormalizedCanvasPoint(e);
    if (!pt) return;

    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drawingRef.current = true;
    setActiveStroke({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      color: highlightColor,
      sizeRatio: highlightSizeRatio,
      points: [pt],
      straight: straightHighlight,
    });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    // 0. Pan zoomed stage
    if (panDragRef.current.active) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      setEditorOffset(
        clampEditorOffset(editorZoom, {
          x: panDragRef.current.origX + dx,
          y: panDragRef.current.origY + dy,
        })
      );
      return;
    }

    // 1. Highlight drawing
    if (activeTool === 'highlight' && drawingRef.current && !panMode) {
      const pt = getNormalizedCanvasPoint(e);
      if (!pt) return;
      setActiveStroke((prev) => {
        if (!prev) return null;
        if (prev.straight) {
          return { ...prev, points: [prev.points[0], pt] };
        }
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.004) {
          return prev;
        }
        return { ...prev, points: [...prev.points, pt] };
      });
      return;
    }

    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    // 2. Perspective quad corner drag
    if (quadDragRef.current !== null) {
      const idx = quadDragRef.current;
      const nx = Math.max(0.01, Math.min(0.99, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0.01, Math.min(0.99, (e.clientY - rect.top) / rect.height));
      setScanQuad((prev) => {
        const next = [...prev] as [
          NormalizedPoint,
          NormalizedPoint,
          NormalizedPoint,
          NormalizedPoint,
        ];
        next[idx] = { x: nx, y: ny };
        return next;
      });
      return;
    }

    // 3. Rect crop drag
    const state = dragStateRef.current;
    if (!state.handle) return;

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
    panDragRef.current.active = false;
    dragStateRef.current.handle = null;
    quadDragRef.current = null;
    if (drawingRef.current) {
      drawingRef.current = false;
      setActiveStroke((current) => {
        if (current) {
          setStrokes((prev) => [...prev, current]);
        }
        return null;
      });
    }
  };

  const handleSave = async () => {
    if (!workingImg || isSaving) return;
    setIsSaving(true);

    try {
      const isQuarterTurn = rotation === 90 || rotation === 270;
      const fullW = isQuarterTurn ? workingImg.height : workingImg.width;
      const fullH = isQuarterTurn ? workingImg.width : workingImg.height;

      const fullCanvas = document.createElement('canvas');
      fullCanvas.width = fullW;
      fullCanvas.height = fullH;
      const fullCtx = fullCanvas.getContext('2d');
      if (!fullCtx) throw new Error('2D context unavailable');

      fullCtx.translate(fullW / 2, fullH / 2);
      fullCtx.rotate((rotation * Math.PI) / 180);
      fullCtx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      fullCtx.drawImage(workingImg, -workingImg.width / 2, -workingImg.height / 2);

      // Apply pixel-level Clear Color / Scan Preset & adjustments
      applyToneAndAdjustments(fullCanvas, {
        preset: tonePreset,
        brightness,
        contrast,
        saturation,
        grayscale,
      });

      // Apply Highlight strokes
      if (strokes.length > 0) {
        renderHighlightStrokes(fullCtx, fullW, fullH, strokes);
      }

      // If user left perspective sub-mode active without clicking straighten, warp first
      let readyCanvas = fullCanvas;
      if (activeTool === 'crop' && cropSubMode === 'perspective') {
        readyCanvas = perspectiveWarpCanvas(fullCanvas, scanQuad, 3200);
      }

      // Apply rectangular crop
      const cropX = Math.round(cropRect.x * readyCanvas.width);
      const cropY = Math.round(cropRect.y * readyCanvas.height);
      const cropW = Math.max(1, Math.round(cropRect.w * readyCanvas.width));
      const cropH = Math.max(1, Math.round(cropRect.h * readyCanvas.height));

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
      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = 'high';

      outCtx.drawImage(readyCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

      const blob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to export edited image'))),
          outMime,
          0.98
        );
      });
      outCanvas.width = 0;
      outCanvas.height = 0;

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
      className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-bold truncate">កែសម្រួល · ស្កែន · ហាយឡាយ</h3>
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
      <div
        ref={stageOuterRef}
        onPointerDownCapture={handleOuterPointerDownCapture}
        onPointerMoveCapture={handleOuterPointerMoveCapture}
        onPointerUpCapture={handleOuterPointerUpCapture}
        onPointerCancelCapture={handleOuterPointerUpCapture}
        onWheel={(e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
          updateEditorZoom(editorZoom * factor);
        }}
        className="flex-1 min-h-0 relative flex items-center justify-center p-3 sm:p-4 overflow-hidden select-none"
      >
        {/* Floating Zoom & Pan Bar */}
        <div
          data-zoom-toolbar="true"
          className="absolute top-3 right-3 z-20 flex items-center gap-1 rounded-xl bg-slate-900/90 border border-slate-700/80 px-1.5 py-1 shadow-lg"
        >
          <button
            type="button"
            onClick={() => updateEditorZoom(editorZoom - 0.25)}
            disabled={editorZoom <= 0.5}
            aria-label="បង្រួម"
            className="w-8 h-8 rounded-lg hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => updateEditorZoom(1)}
            title="កំណត់ 100% វិញ"
            className="h-8 px-1.5 rounded-lg hover:bg-slate-800 text-[11px] font-mono tabular-nums min-w-[44px] text-center"
          >
            {Math.round(editorZoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => updateEditorZoom(editorZoom + 0.25)}
            disabled={editorZoom >= 5}
            aria-label="ពង្រីក"
            className="w-8 h-8 rounded-lg hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {Math.abs(editorZoom - 1) > 0.05 && (
            <button
              type="button"
              onClick={() => updateEditorZoom(1)}
              title="កំណត់ 100%"
              aria-label="កំណត់ 100%"
              className="w-8 h-8 rounded-lg hover:bg-slate-800 flex items-center justify-center"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          {editorZoom > 1.01 && (activeTool === 'highlight' || activeTool === 'crop') && (
            <button
              type="button"
              onClick={() => setPanMode((v) => !v)}
              title="រំកិលរូបភាព"
              aria-label="រំកិលរូបភាព"
              className={`h-8 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                panMode ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <Move className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">រំកិល</span>
            </button>
          )}
        </div>

        <div
          ref={stageRef}
          style={{
            transform: `translate3d(${editorOffset.x}px, ${editorOffset.y}px, 0) scale(${editorZoom})`,
            transformOrigin: 'center center',
          }}
          onPointerDown={handleStagePointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className={`relative inline-flex items-center justify-center max-w-full max-h-full touch-none ${
            canPanWithDrag
              ? 'cursor-grab active:cursor-grabbing'
              : activeTool === 'highlight'
                ? 'cursor-crosshair'
                : ''
          }`}
        >
          <canvas
            ref={previewCanvasRef}
            className="max-w-full max-h-[48vh] sm:max-h-[58vh] object-contain rounded shadow-lg bg-slate-900"
          />

          {/* Interactive Rectangular Crop Overlay */}
          {activeTool === 'crop' && cropSubMode === 'rect' && (
            <div className="absolute inset-0">
              <div
                style={{
                  left: `${cropRect.x * 100}%`,
                  top: `${cropRect.y * 100}%`,
                  width: `${cropRect.w * 100}%`,
                  height: `${cropRect.h * 100}%`,
                  boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.65)',
                }}
                onPointerDown={(e) => startCropDrag(e, 'move')}
                className="absolute border-2 border-blue-400 cursor-move"
              >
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

                <button
                  type="button"
                  aria-label="កែជ្រុងលើឆ្វេង"
                  onPointerDown={(e) => startCropDrag(e, 'nw')}
                  className="absolute -top-3 -left-3 w-6 h-6 rounded-full bg-blue-500 border-2 border-white shadow cursor-nwse-resize"
                />
                <button
                  type="button"
                  aria-label="កែជ្រុងលើស្តាំ"
                  onPointerDown={(e) => startCropDrag(e, 'ne')}
                  className="absolute -top-3 -right-3 w-6 h-6 rounded-full bg-blue-500 border-2 border-white shadow cursor-nesw-resize"
                />
                <button
                  type="button"
                  aria-label="កែជ្រុងក្រោមឆ្វេង"
                  onPointerDown={(e) => startCropDrag(e, 'sw')}
                  className="absolute -bottom-3 -left-3 w-6 h-6 rounded-full bg-blue-500 border-2 border-white shadow cursor-nesw-resize"
                />
                <button
                  type="button"
                  aria-label="កែជ្រុងក្រោមស្តាំ"
                  onPointerDown={(e) => startCropDrag(e, 'se')}
                  className="absolute -bottom-3 -right-3 w-6 h-6 rounded-full bg-blue-500 border-2 border-white shadow cursor-nwse-resize"
                />
              </div>
            </div>
          )}

          {/* Interactive 4-Corner Perspective Scan Quad Overlay */}
          {activeTool === 'crop' && cropSubMode === 'perspective' && (
            <div className="absolute inset-0">
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                <polygon
                  points={scanQuad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                  fill="rgba(59, 130, 246, 0.14)"
                  stroke="#38BDF8"
                  strokeWidth="0.7"
                />
              </svg>
              {scanQuad.map((pt, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`ជ្រុង Scan ទី ${idx + 1}`}
                  style={{
                    left: `${pt.x * 100}%`,
                    top: `${pt.y * 100}%`,
                  }}
                  onPointerDown={(e) => startQuadDrag(e, idx as QuadCornerIndex)}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-sky-500 border-2 border-white shadow-md cursor-grab active:cursor-grabbing flex items-center justify-center"
                >
                  <span className="w-2 h-2 rounded-full bg-white" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Editor Controls Footer */}
      <div className="bg-slate-900 border-t border-slate-800 px-3 sm:px-4 py-3 space-y-3 shrink-0 pb-safe">
        {/* Tool Mode Tabs */}
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTool('transform')}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              activeTool === 'transform'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>បង្វិល</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('crop')}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              activeTool === 'crop'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <ScanLine className="w-3.5 h-3.5" />
            <span>កាត់ &amp; ស្កែន</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('highlight')}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              activeTool === 'highlight'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Highlighter className="w-3.5 h-3.5" />
            <span>ហាយឡាយ</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('adjust')}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              activeTool === 'adjust'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>ពណ៌ច្បាស់</span>
          </button>
        </div>

        {/* Tool 1: Transform */}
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

        {/* Tool 2: Crop & Perspective Scan */}
        {activeTool === 'crop' && (
          <div className="max-w-xl mx-auto space-y-2.5">
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setCropSubMode('rect')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                  cropSubMode === 'rect'
                    ? 'bg-slate-700 text-white border border-blue-400'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Crop className="w-3.5 h-3.5" />
                <span>កាត់ជ្រុងត្រង់</span>
              </button>
              <button
                type="button"
                onClick={() => setCropSubMode('perspective')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                  cropSubMode === 'perspective'
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <ScanLine className="w-3.5 h-3.5" />
                <span>តម្រង់ជ្រុង Scan (៤ ជ្រុង)</span>
              </button>
            </div>

            {cropSubMode === 'rect' ? (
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
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setScanQuad([
                      { x: 0.02, y: 0.02 },
                      { x: 0.98, y: 0.02 },
                      { x: 0.98, y: 0.98 },
                      { x: 0.02, y: 0.98 },
                    ])
                  }
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
                >
                  កំណត់ ៤ ជ្រុងពេញ
                </button>
                <button
                  type="button"
                  onClick={handleApplyPerspectiveStraighten}
                  className="min-h-[38px] px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>តម្រង់ជ្រុងឯកសារឥឡូវនេះ</span>
                </button>
                {isStraightened && (
                  <span className="text-[11px] text-emerald-400 font-medium">
                    បានតម្រង់ជ្រុងរួច
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tool 3: Highlight Marker */}
        {activeTool === 'highlight' && (
          <div className="max-w-xl mx-auto space-y-2.5">
            <div className="flex flex-wrap items-center justify-center gap-2">
              {/* Color Swatches */}
              <div className="flex items-center gap-1.5 bg-slate-800/80 px-2.5 py-1.5 rounded-lg">
                {HIGHLIGHT_COLORS.map((swatch) => {
                  const selected = highlightColor === swatch.hex;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => setHighlightColor(swatch.hex)}
                      title={swatch.label}
                      aria-label={`ពណ៌ហាយឡាយ ${swatch.label}`}
                      style={{ backgroundColor: swatch.hex }}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        selected ? 'border-white scale-110' : 'border-transparent opacity-80'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Brush Size */}
              <div className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-lg">
                {HIGHLIGHT_SIZES.map((sz) => (
                  <button
                    key={sz.id}
                    type="button"
                    onClick={() => setHighlightSizeRatio(sz.ratio)}
                    className={`min-h-[30px] px-2.5 py-1 rounded text-xs font-semibold ${
                      highlightSizeRatio === sz.ratio
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>

              {/* Straight Line vs Freehand */}
              <button
                type="button"
                onClick={() => setStraightHighlight((v) => !v)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                  straightHighlight
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {straightHighlight ? (
                  <>
                    <Minus className="w-3.5 h-3.5" />
                    <span>បន្ទាត់ត្រង់</span>
                  </>
                ) : (
                  <>
                    <PenTool className="w-3.5 h-3.5" />
                    <span>គូសសេរី</span>
                  </>
                )}
              </button>

              {/* Undo & Clear */}
              <button
                type="button"
                disabled={strokes.length === 0}
                onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium inline-flex items-center gap-1"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>ត្រឡប់</span>
              </button>
              <button
                type="button"
                disabled={strokes.length === 0}
                onClick={() => setStrokes([])}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 disabled:opacity-40 text-rose-300 text-xs font-medium inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>លុបអស់</span>
              </button>
            </div>
            <p className="text-center text-[11px] text-slate-400">
              អូសម្រាមដៃ ឬ Mouse លើរូបភាពខាងលើដើម្បីហាយឡាយចំណុចសំខាន់ៗ (អក្សរខាងក្រោមនៅតែច្បាស់)
            </p>
          </div>
        )}

        {/* Tool 4: Clear Color Presets & Adjustments */}
        {activeTool === 'adjust' && (
          <div className="max-w-2xl mx-auto space-y-2.5">
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {COLOR_TONE_OPTIONS.map((option) => {
                const active = tonePreset === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => applyPreset(option.id)}
                    title={option.description}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    {option.shortLabel}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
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
                  max={180}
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
