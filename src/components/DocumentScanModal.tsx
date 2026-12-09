import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Highlighter,
  ImagePlus,
  Loader2,
  Move,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanLine,
  Sparkles,
  SwitchCamera,
  Trash2,
  Undo2,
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

interface DocumentScanModalProps {
  onAddScannedFile: (file: File) => void;
  onClose: () => void;
  onNotify: (message: string, type?: ToastType) => void;
}

type ScanStep = 'capture' | 'corners' | 'enhance';
type CornerIdx = 0 | 1 | 2 | 3 | null;

const INITIAL_QUAD: [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint] = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
];

export function DocumentScanModal({
  onAddScannedFile,
  onClose,
  onNotify,
}: DocumentScanModalProps) {
  const [step, setStep] = useState<ScanStep>('capture');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string>('');
  const [hasCameraStream, setHasCameraStream] = useState<boolean>(false);

  const [capturedUrl, setCapturedUrl] = useState<string>('');
  const [capturedImg, setCapturedImg] = useState<HTMLImageElement | null>(null);
  const [quad, setQuad] = useState<
    [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint]
  >(INITIAL_QUAD);

  const [straightCanvas, setStraightCanvas] = useState<HTMLCanvasElement | null>(null);
  const [tonePreset, setTonePreset] = useState<ColorTonePreset>('magic-scan');
  const [rotation, setRotation] = useState<number>(0);

  // Quick highlight in scan review
  const [highlightMode, setHighlightMode] = useState<boolean>(false);
  const [highlightColor, setHighlightColor] = useState<string>(HIGHLIGHT_COLORS[0].hex);
  const [strokes, setStrokes] = useState<HighlightStroke[]>([]);
  const [activeStroke, setActiveStroke] = useState<HighlightStroke | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const [scanZoom, setScanZoom] = useState<number>(1);
  const [scanOffset, setScanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [scanPanMode, setScanPanMode] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const scanOuterRef = useRef<HTMLDivElement | null>(null);
  const scanContentRef = useRef<HTMLDivElement | null>(null);
  const cornerStageRef = useRef<HTMLDivElement | null>(null);
  const enhanceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const enhanceBaseRef = useRef<HTMLCanvasElement | null>(null);

  const draggingCornerRef = useRef<CornerIdx>(null);
  const drawingRef = useRef<boolean>(false);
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
  const strokesRef = useRef<HighlightStroke[]>([]);
  strokesRef.current = strokes;
  const activeStrokeRef = useRef<HighlightStroke | null>(null);
  activeStrokeRef.current = activeStroke;

  const resetScanZoom = useCallback(() => {
    setScanZoom(1);
    setScanOffset({ x: 0, y: 0 });
    setScanPanMode(false);
  }, []);

  const clampScanOffset = useCallback((nextScale: number, raw: { x: number; y: number }) => {
    const outer = scanOuterRef.current;
    const content = scanContentRef.current;
    if (!outer || !content) return nextScale <= 1.001 ? { x: 0, y: 0 } : raw;
    const oRect = outer.getBoundingClientRect();
    const cw = content.offsetWidth || oRect.width * 0.8;
    const ch = content.offsetHeight || oRect.height * 0.8;
    const maxX = cw * nextScale > oRect.width ? (cw * nextScale - oRect.width) / 2 + 40 : 0;
    const maxY = ch * nextScale > oRect.height ? (ch * nextScale - oRect.height) / 2 + 40 : 0;
    return {
      x: Math.max(-maxX, Math.min(maxX, raw.x)),
      y: Math.max(-maxY, Math.min(maxY, raw.y)),
    };
  }, []);

  const updateScanZoom = useCallback(
    (nextScale: number, nextOffsetOverride?: { x: number; y: number }) => {
      const clamped = Math.max(0.5, Math.min(5, Number(nextScale.toFixed(2))));
      setScanZoom(clamped);
      if (clamped <= 1.001) {
        setScanOffset({ x: 0, y: 0 });
        setScanPanMode(false);
      } else {
        setScanOffset((prev) => clampScanOffset(clamped, nextOffsetOverride ?? prev));
      }
    },
    [clampScanOffset]
  );

  const handleScanOuterPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-zoom-toolbar="true"]')) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointersRef.current.size === 2) {
      draggingCornerRef.current = null;
      drawingRef.current = false;
      panDragRef.current.active = false;
      setActiveStroke(null);

      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchZoomRef.current = {
        startDist: Math.max(1, dist),
        startScale: scanZoom,
        prevMid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
      };
    }
  };

  const handleScanOuterPointerMoveCapture = (e: React.PointerEvent<HTMLDivElement>) => {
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
      const outer = scanOuterRef.current;
      if (outer) {
        const rect = outer.getBoundingClientRect();
        const rx = mid.x - (rect.left + rect.width / 2);
        const ry = mid.y - (rect.top + rect.height / 2);
        const lx = (rx - scanOffset.x) / scanZoom;
        const ly = (ry - scanOffset.y) / scanZoom;
        const panDx = mid.x - pinchZoomRef.current.prevMid.x;
        const panDy = mid.y - pinchZoomRef.current.prevMid.y;
        pinchZoomRef.current.prevMid = mid;
        updateScanZoom(targetScale, {
          x: rx - lx * targetScale + panDx,
          y: ry - ly * targetScale + panDy,
        });
      } else {
        updateScanZoom(targetScale);
      }
    }
  };

  const handleScanOuterPointerUpCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchZoomRef.current = null;
    }
  };

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setHasCameraStream(false);
  }, []);

  useEffect(() => {
    if (step !== 'capture') {
      stopCamera();
      return;
    }

    let cancelled = false;
    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('ឧបករណ៍ ឬកម្មវិធីរុករកនេះមិនអនុញ្ញាតឱ្យបើកកាមេរ៉ាផ្ទាល់ទេ សូមជ្រើសរើសរូបភាពខាងក្រោម។');
        return;
      }

      stopCamera();
      setCameraError('');

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        setHasCameraStream(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        if (!cancelled) {
          setCameraError('មិនអាចបើកកាមេរ៉ាផ្ទាល់បានទេ (ឬមិនទាន់អនុញ្ញាតសិទ្ធិ) — អ្នកអាចថត ឬជ្រើសរូបភាពពីឧបករណ៍បាន។');
        }
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [step, facingMode, stopCamera]);

  useEffect(() => {
    return () => {
      if (capturedUrl) URL.revokeObjectURL(capturedUrl);
    };
  }, [capturedUrl]);

  const loadCapturedUrl = (url: string) => {
    const img = new Image();
    img.onload = () => {
      setCapturedUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      setCapturedImg(img);
      setQuad(INITIAL_QUAD);
      setStrokes([]);
      setActiveStroke(null);
      setRotation(0);
      setHighlightMode(false);
      resetScanZoom();
      setStep('corners');
    };
    img.onerror = () => onNotify('មិនអាចផ្ទុករូបភាពសម្រាប់ Scan បានទេ!', 'error');
    img.src = url;
  };

  const handleCameraCapture = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        loadCapturedUrl(URL.createObjectURL(blob));
      },
      'image/jpeg',
      0.94
    );
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!file.type.startsWith('image/')) {
      onNotify('សូមជ្រើសរើសឯកសាររូបភាព!', 'error');
      return;
    }
    loadCapturedUrl(URL.createObjectURL(file));
  };

  const handleStraightenToEnhance = () => {
    if (!capturedImg) return;
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = capturedImg.width;
    srcCanvas.height = capturedImg.height;
    const sCtx = srcCanvas.getContext('2d');
    if (!sCtx) return;

    sCtx.drawImage(capturedImg, 0, 0);
    const warped = perspectiveWarpCanvas(srcCanvas, quad, 3200);
    setStraightCanvas(warped);
    setTonePreset('magic-scan');
    setRotation(0);
    setStrokes([]);
    resetScanZoom();
    setStep('enhance');
  };

  const compositeEnhancePreview = useCallback(
    (strokeList: HighlightStroke[], liveStroke: HighlightStroke | null) => {
      const target = enhanceCanvasRef.current;
      const base = enhanceBaseRef.current;
      if (!target || !base) return;

      if (target.width !== base.width || target.height !== base.height) {
        target.width = base.width;
        target.height = base.height;
      }

      const ctx = target.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, target.width, target.height);
      ctx.drawImage(base, 0, 0);

      const all = liveStroke ? [...strokeList, liveStroke] : strokeList;
      if (all.length > 0) {
        renderHighlightStrokes(ctx, target.width, target.height, all);
      }
    },
    []
  );

  // Build cached tone-enhanced preview canvas in 'enhance' step
  useEffect(() => {
    if (step !== 'enhance' || !straightCanvas) return;

    const isQuarterTurn = rotation === 90 || rotation === 270;
    const rawW = isQuarterTurn ? straightCanvas.height : straightCanvas.width;
    const rawH = isQuarterTurn ? straightCanvas.width : straightCanvas.height;

    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
    const targetW = Math.max(1, Math.round(rawW * scale));
    const targetH = Math.max(1, Math.round(rawH * scale));

    const offscreen = enhanceBaseRef.current || document.createElement('canvas');
    offscreen.width = targetW;
    offscreen.height = targetH;
    enhanceBaseRef.current = offscreen;

    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, targetW, targetH);
    ctx.save();
    ctx.translate(targetW / 2, targetH / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    const drawW = straightCanvas.width * scale;
    const drawH = straightCanvas.height * scale;
    ctx.drawImage(straightCanvas, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    applyToneAndAdjustments(offscreen, { preset: tonePreset });
    compositeEnhancePreview(strokesRef.current, activeStrokeRef.current);
  }, [step, straightCanvas, tonePreset, rotation, compositeEnhancePreview]);

  useEffect(() => {
    if (step === 'enhance') {
      compositeEnhancePreview(strokes, activeStroke);
    }
  }, [step, strokes, activeStroke, compositeEnhancePreview]);

  // Drag 4 corners or pan in 'corners' step
  const handleCornerStagePointerDown = (e: React.PointerEvent) => {
    if (activePointersRef.current.size >= 2) return;
    if (scanZoom > 1.01) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      panDragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: scanOffset.x,
        origY: scanOffset.y,
      };
    }
  };

  const handleCornerPointerMove = (e: React.PointerEvent) => {
    if (panDragRef.current.active) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      setScanOffset(
        clampScanOffset(scanZoom, {
          x: panDragRef.current.origX + dx,
          y: panDragRef.current.origY + dy,
        })
      );
      return;
    }

    if (draggingCornerRef.current === null || !cornerStageRef.current) return;
    const rect = cornerStageRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const idx = draggingCornerRef.current;
    const nx = Math.max(0.01, Math.min(0.99, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.01, Math.min(0.99, (e.clientY - rect.top) / rect.height));
    setQuad((prev) => {
      const next = [...prev] as [
        NormalizedPoint,
        NormalizedPoint,
        NormalizedPoint,
        NormalizedPoint,
      ];
      next[idx] = { x: nx, y: ny };
      return next;
    });
  };

  // Highlight strokes & zoom pan in 'enhance' step
  const getEnhancePoint = (e: React.PointerEvent): NormalizedPoint | null => {
    const canvas = enhanceCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleEnhancePointerDown = (e: React.PointerEvent) => {
    if (activePointersRef.current.size >= 2) return;
    if (scanZoom > 1.01 && (!highlightMode || scanPanMode)) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      panDragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: scanOffset.x,
        origY: scanOffset.y,
      };
      return;
    }

    if (!highlightMode) return;
    const pt = getEnhancePoint(e);
    if (!pt) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drawingRef.current = true;
    setActiveStroke({
      id: `${Date.now()}`,
      color: highlightColor,
      sizeRatio: HIGHLIGHT_SIZES[1].ratio,
      points: [pt],
      straight: false,
    });
  };

  const handleEnhancePointerMove = (e: React.PointerEvent) => {
    if (panDragRef.current.active) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      setScanOffset(
        clampScanOffset(scanZoom, {
          x: panDragRef.current.origX + dx,
          y: panDragRef.current.origY + dy,
        })
      );
      return;
    }

    if (!highlightMode || scanPanMode || !drawingRef.current) return;
    const pt = getEnhancePoint(e);
    if (!pt) return;
    setActiveStroke((prev) => {
      if (!prev) return null;
      const last = prev.points[prev.points.length - 1];
      if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.004) return prev;
      return { ...prev, points: [...prev.points, pt] };
    });
  };

  const handleEnhancePointerUp = () => {
    panDragRef.current.active = false;
    if (!drawingRef.current) return;
    drawingRef.current = false;
    setActiveStroke((curr) => {
      if (curr) setStrokes((prev) => [...prev, curr]);
      return null;
    });
  };

  const exportScannedFile = async (continueNext: boolean) => {
    if (!straightCanvas || isExporting) return;
    setIsExporting(true);

    try {
      const isQuarterTurn = rotation === 90 || rotation === 270;
      const fullW = isQuarterTurn ? straightCanvas.height : straightCanvas.width;
      const fullH = isQuarterTurn ? straightCanvas.width : straightCanvas.height;

      const outCanvas = document.createElement('canvas');
      outCanvas.width = fullW;
      outCanvas.height = fullH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('2D context unavailable');

      ctx.translate(fullW / 2, fullH / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(straightCanvas, -straightCanvas.width / 2, -straightCanvas.height / 2);

      applyToneAndAdjustments(outCanvas, { preset: tonePreset });
      if (strokes.length > 0) {
        renderHighlightStrokes(ctx, fullW, fullH, strokes);
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to export scan'))),
          'image/jpeg',
          0.98
        );
      });
      outCanvas.width = 0;
      outCanvas.height = 0;

      const fileName = `scan_${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.jpg`;
      const scannedFile = new File([blob], fileName, { type: 'image/jpeg' });
      onAddScannedFile(scannedFile);
      onNotify('បានបញ្ចូលទំព័រ Scan រួចរាល់!', 'success');

      if (continueNext) {
        setCapturedImg(null);
        setStraightCanvas(null);
        setStrokes([]);
        setRotation(0);
        setStep('capture');
      } else {
        onClose();
      }
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការរក្សាទុកទំព័រ Scan!', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ស្កែនឯកសារ (Document Scanner)"
      className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col"
    >
      {/* Top Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0">
            <ScanLine className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold truncate">ស្កែនឯកសារ (Scan Document)</h3>
            <p className="text-[11px] text-slate-400 truncate">
              {step === 'capture' && 'ជំហាន ១/៣ · ថត ឬជ្រើសរូបភាពឯកសារ'}
              {step === 'corners' && 'ជំហាន ២/៣ · អូសកែជ្រុងក្រដាសទាំង ៤'}
              {step === 'enhance' && 'ជំហាន ៣/៣ · ជ្រើសពណ៌ច្បាស់ & ហាយឡាយ'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="បិទ"
          className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Step 1: Capture / File Picker */}
      {step === 'capture' && (
        <>
          <div className="flex-1 min-h-0 relative flex items-center justify-center p-4 overflow-hidden">
            {hasCameraStream && !cameraError ? (
              <div className="relative max-w-full max-h-full rounded-2xl overflow-hidden border border-slate-800 bg-black">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="max-h-[60vh] w-auto object-contain"
                />
                {/* Document Frame Guide */}
                <div className="absolute inset-6 border-2 border-dashed border-sky-400/70 rounded-xl pointer-events-none" />
              </div>
            ) : (
              <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-blue-600/20 text-blue-400 flex items-center justify-center mx-auto">
                  <Camera className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="text-base font-bold text-white">ត្រៀមស្កែនឯកសារ</h4>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    {cameraError || 'កំពុងភ្ជាប់កាមេរ៉ា... ឬជ្រើសរើសរូបភាពពីឧបករណ៍របស់អ្នក។'}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="bg-slate-900 border-t border-slate-800 px-4 py-4 shrink-0 pb-safe">
            <input
              ref={nativeCameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFilePicked}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/jpeg, image/png, image/webp"
              onChange={handleFilePicked}
              className="hidden"
            />

            <div className="max-w-xl mx-auto flex flex-wrap items-center justify-center gap-2.5">
              {hasCameraStream && !cameraError && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                    }
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
                  >
                    <SwitchCamera className="w-4 h-4" />
                    <span>ប្តូរកាមេរ៉ា</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCameraCapture}
                    className="min-h-[48px] px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center gap-2 shadow-lg"
                  >
                    <Camera className="w-5 h-5" />
                    <span>ថតរូប Scan</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => nativeCameraInputRef.current?.click()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4" />
                <span>កាមេរ៉ាទូរស័ព្ទ</span>
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
              >
                <ImagePlus className="w-4 h-4" />
                <span>រើសរូបពីម៉ាស៊ីន</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Step 2: 4-Corner Perspective Adjustment */}
      {step === 'corners' && capturedUrl && (
        <>
          <div
            ref={scanOuterRef}
            onPointerDownCapture={handleScanOuterPointerDownCapture}
            onPointerMoveCapture={handleScanOuterPointerMoveCapture}
            onPointerUpCapture={handleScanOuterPointerUpCapture}
            onPointerCancelCapture={handleScanOuterPointerUpCapture}
            onWheel={(e) => {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
              updateScanZoom(scanZoom * factor);
            }}
            className="flex-1 min-h-0 relative flex items-center justify-center p-4 overflow-hidden select-none"
          >
            {/* Floating Zoom Bar */}
            <div
              data-zoom-toolbar="true"
              className="absolute top-3 right-3 z-20 flex items-center gap-1 rounded-xl bg-slate-900/90 border border-slate-700/80 px-1.5 py-1 shadow-lg"
            >
              <button
                type="button"
                onClick={() => updateScanZoom(scanZoom - 0.25)}
                disabled={scanZoom <= 0.5}
                aria-label="បង្រួម"
                className="w-8 h-8 rounded-lg hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updateScanZoom(1)}
                title="កំណត់ 100% វិញ"
                className="h-8 px-1.5 rounded-lg hover:bg-slate-800 text-[11px] font-mono tabular-nums min-w-[44px] text-center"
              >
                {Math.round(scanZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => updateScanZoom(scanZoom + 0.25)}
                disabled={scanZoom >= 5}
                aria-label="ពង្រីក"
                className="w-8 h-8 rounded-lg hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              {Math.abs(scanZoom - 1) > 0.05 && (
                <button
                  type="button"
                  onClick={() => updateScanZoom(1)}
                  title="កំណត់ 100%"
                  aria-label="កំណត់ 100%"
                  className="w-8 h-8 rounded-lg hover:bg-slate-800 flex items-center justify-center"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              {scanZoom > 1.01 && (
                <button
                  type="button"
                  onClick={() => setScanPanMode((v) => !v)}
                  title="រំកិលរូបភាព"
                  className={`h-8 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 ${
                    scanPanMode
                      ? 'bg-blue-600 text-white'
                      : 'hover:bg-slate-800 text-slate-200'
                  }`}
                >
                  <Move className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">រំកិល</span>
                </button>
              )}
            </div>

            <div
              ref={scanContentRef}
              style={{
                transform: `translate3d(${scanOffset.x}px, ${scanOffset.y}px, 0) scale(${scanZoom})`,
                transformOrigin: 'center center',
              }}
              className="inline-flex items-center justify-center max-w-full max-h-full"
            >
              <div
                ref={cornerStageRef}
                onPointerDown={handleCornerStagePointerDown}
                onPointerMove={handleCornerPointerMove}
                onPointerUp={() => {
                  panDragRef.current.active = false;
                  draggingCornerRef.current = null;
                }}
                onPointerCancel={() => {
                  panDragRef.current.active = false;
                  draggingCornerRef.current = null;
                }}
                className={`relative inline-flex items-center justify-center max-w-full max-h-full touch-none ${
                  scanZoom > 1.01 ? 'cursor-grab active:cursor-grabbing' : ''
                }`}
              >
                <img
                  src={capturedUrl}
                  alt="ឯកសារ Scan"
                  draggable={false}
                  className="max-w-full max-h-[58vh] object-contain rounded shadow-lg pointer-events-none select-none"
                />
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  <polygon
                    points={quad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                    fill="rgba(56, 189, 248, 0.16)"
                    stroke="#38BDF8"
                    strokeWidth="0.7"
                  />
                </svg>
                {quad.map((pt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`កែជ្រុងទី ${idx + 1}`}
                    style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                    onPointerDown={(e) => {
                      if (scanPanMode) return;
                      e.preventDefault();
                      e.stopPropagation();
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      draggingCornerRef.current = idx as CornerIdx;
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-sky-500 border-2 border-white shadow-lg cursor-grab active:cursor-grabbing flex items-center justify-center"
                  >
                    <span className="w-2 h-2 rounded-full bg-white" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-slate-900 border-t border-slate-800 px-4 py-3 shrink-0 pb-safe">
            <div className="max-w-xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetScanZoom();
                    setStep('capture');
                  }}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold"
                >
                  ថតម្តងទៀត
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setQuad([
                      { x: 0.01, y: 0.01 },
                      { x: 0.99, y: 0.01 },
                      { x: 0.99, y: 0.99 },
                      { x: 0.01, y: 0.99 },
                    ])
                  }
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>ពេញផ្ទៃ</span>
                </button>
              </div>
              <button
                type="button"
                onClick={handleStraightenToEnhance}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                <span>តម្រង់ជ្រុង &amp; បន្ត</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Step 3: Enhance Color Clarity & Optional Highlight */}
      {step === 'enhance' && (
        <>
          <div
            ref={scanOuterRef}
            onPointerDownCapture={handleScanOuterPointerDownCapture}
            onPointerMoveCapture={handleScanOuterPointerMoveCapture}
            onPointerUpCapture={handleScanOuterPointerUpCapture}
            onPointerCancelCapture={handleScanOuterPointerUpCapture}
            onWheel={(e) => {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
              updateScanZoom(scanZoom * factor);
            }}
            className="flex-1 min-h-0 relative flex items-center justify-center p-3 sm:p-4 overflow-hidden select-none"
          >
            {/* Floating Zoom Bar */}
            <div
              data-zoom-toolbar="true"
              className="absolute top-3 right-3 z-20 flex items-center gap-1 rounded-xl bg-slate-900/90 border border-slate-700/80 px-1.5 py-1 shadow-lg"
            >
              <button
                type="button"
                onClick={() => updateScanZoom(scanZoom - 0.25)}
                disabled={scanZoom <= 0.5}
                aria-label="បង្រួម"
                className="w-8 h-8 rounded-lg hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updateScanZoom(1)}
                title="កំណត់ 100% វិញ"
                className="h-8 px-1.5 rounded-lg hover:bg-slate-800 text-[11px] font-mono tabular-nums min-w-[44px] text-center"
              >
                {Math.round(scanZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => updateScanZoom(scanZoom + 0.25)}
                disabled={scanZoom >= 5}
                aria-label="ពង្រីក"
                className="w-8 h-8 rounded-lg hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              {Math.abs(scanZoom - 1) > 0.05 && (
                <button
                  type="button"
                  onClick={() => updateScanZoom(1)}
                  title="កំណត់ 100%"
                  aria-label="កំណត់ 100%"
                  className="w-8 h-8 rounded-lg hover:bg-slate-800 flex items-center justify-center"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              {scanZoom > 1.01 && highlightMode && (
                <button
                  type="button"
                  onClick={() => setScanPanMode((v) => !v)}
                  title="រំកិលរូបភាព"
                  className={`h-8 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 ${
                    scanPanMode
                      ? 'bg-blue-600 text-white'
                      : 'hover:bg-slate-800 text-slate-200'
                  }`}
                >
                  <Move className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">រំកិល</span>
                </button>
              )}
            </div>

            <div
              ref={scanContentRef}
              style={{
                transform: `translate3d(${scanOffset.x}px, ${scanOffset.y}px, 0) scale(${scanZoom})`,
                transformOrigin: 'center center',
              }}
              className="inline-flex items-center justify-center max-w-full max-h-full"
            >
              <div
                onPointerDown={handleEnhancePointerDown}
                onPointerMove={handleEnhancePointerMove}
                onPointerUp={handleEnhancePointerUp}
                onPointerCancel={handleEnhancePointerUp}
                className={`relative inline-flex items-center justify-center max-w-full max-h-full touch-none ${
                  scanZoom > 1.01 && (!highlightMode || scanPanMode)
                    ? 'cursor-grab active:cursor-grabbing'
                    : highlightMode
                      ? 'cursor-crosshair'
                      : ''
                }`}
              >
                <canvas
                  ref={enhanceCanvasRef}
                  className="max-w-full max-h-[50vh] sm:max-h-[56vh] object-contain rounded shadow-lg bg-white"
                />
              </div>
            </div>
          </div>

          <div className="bg-slate-900 border-t border-slate-800 px-3 sm:px-4 py-3 space-y-3 shrink-0 pb-safe">
            {/* Color Presets */}
            <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-center gap-1.5">
              {COLOR_TONE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTonePreset(opt.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    tonePreset === opt.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>

            {/* Rotate & Highlight Controls */}
            <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>បង្វិល 90°</span>
              </button>

              <button
                type="button"
                onClick={() => setHighlightMode((v) => !v)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                  highlightMode
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
              >
                <Highlighter className="w-3.5 h-3.5" />
                <span>{highlightMode ? 'កំពុងហាយឡាយ' : 'ហាយឡាយ'}</span>
              </button>

              {highlightMode && (
                <div className="flex items-center gap-1.5 bg-slate-800 px-2 py-1 rounded-lg">
                  {HIGHLIGHT_COLORS.map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => setHighlightColor(swatch.hex)}
                      aria-label={swatch.label}
                      style={{ backgroundColor: swatch.hex }}
                      className={`w-6 h-6 rounded-full border-2 ${
                        highlightColor === swatch.hex ? 'border-white scale-110' : 'border-transparent'
                      }`}
                    />
                  ))}
                  <button
                    type="button"
                    disabled={strokes.length === 0}
                    onClick={() => setStrokes((p) => p.slice(0, -1))}
                    className="p-1 text-slate-300 hover:text-white disabled:opacity-35"
                    aria-label="ត្រឡប់ក្រោយ"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={strokes.length === 0}
                    onClick={() => setStrokes([])}
                    className="p-1 text-rose-400 hover:text-rose-300 disabled:opacity-35"
                    aria-label="សម្អាតហាយឡាយ"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Footer Action Buttons */}
            <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetScanZoom();
                  setStep('corners');
                }}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold"
              >
                កែជ្រុងវិញ
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void exportScannedFile(true)}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>រក្សាទុក &amp; ស្កែនទៀត</span>
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void exportScannedFile(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  {isExporting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>កំពុងបញ្ចូល...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>បញ្ចូលទៅ PDF</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
