import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface ZoomOffset {
  x: number;
  y: number;
}

interface ZoomableViewportProps {
  scale: number;
  offset: ZoomOffset;
  minScale?: number;
  maxScale?: number;
  onZoomChange: (nextScale: number, nextOffset: ZoomOffset) => void;
  children: React.ReactNode;
  className?: string;
}

interface PointerPos {
  x: number;
  y: number;
}

export function ZoomableViewport({
  scale,
  offset,
  minScale = 0.5,
  maxScale = 5,
  onZoomChange,
  children,
  className = '',
}: ZoomableViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const [baseSize, setBaseSize] = useState<{ w: number; h: number } | null>(null);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  const pointersRef = useRef<Map<number, PointerPos>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startScale: number;
    prevMid: PointerPos;
  } | null>(null);
  const panStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  // Track exact 1x fitted dimensions whenever scale === 1 so zooming resizes layout natively (no GPU texture blur)
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    const measure = () => {
      if (Math.abs(scaleRef.current - 1) <= 0.001) {
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        if (w > 0 && h > 0) {
          setBaseSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
        }
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scale]);

  const clampScale = useCallback(
    (s: number) => Math.max(minScale, Math.min(maxScale, Number(s.toFixed(3)))),
    [minScale, maxScale]
  );

  const clampOffset = useCallback(
    (nextScale: number, raw: ZoomOffset): ZoomOffset => {
      const container = containerRef.current;
      const content = contentRef.current;
      if (!container || !content) {
        return nextScale <= 1.001 ? { x: 0, y: 0 } : raw;
      }

      const cRect = container.getBoundingClientRect();
      const baseW = baseSize?.w ?? (content.offsetWidth / Math.max(0.5, scaleRef.current) || cRect.width * 0.8);
      const baseH = baseSize?.h ?? (content.offsetHeight / Math.max(0.5, scaleRef.current) || cRect.height * 0.8);

      const maxX = baseW * nextScale > cRect.width ? (baseW * nextScale - cRect.width) / 2 + 28 : 0;
      const maxY = baseH * nextScale > cRect.height ? (baseH * nextScale - cRect.height) / 2 + 28 : 0;

      return {
        x: Math.max(-maxX, Math.min(maxX, raw.x)),
        y: Math.max(-maxY, Math.min(maxY, raw.y)),
      };
    },
    [baseSize]
  );

  const zoomAroundPoint = useCallback(
    (targetScale: number, clientX: number, clientY: number, panDelta: ZoomOffset = { x: 0, y: 0 }) => {
      const nextScale = clampScale(targetScale);
      const container = containerRef.current;
      if (!container) {
        onZoomChange(nextScale, { x: 0, y: 0 });
        return;
      }

      const rect = container.getBoundingClientRect();
      const rx = clientX - (rect.left + rect.width / 2);
      const ry = clientY - (rect.top + rect.height / 2);

      const lx = (rx - offset.x) / scale;
      const ly = (ry - offset.y) / scale;

      const rawOffset = {
        x: rx - lx * nextScale + panDelta.x,
        y: ry - ly * nextScale + panDelta.y,
      };

      onZoomChange(nextScale, clampOffset(nextScale, rawOffset));
    },
    [clampScale, clampOffset, offset.x, offset.y, onZoomChange, scale]
  );

  // Re-clamp offset if scale changed externally via +/- buttons
  useEffect(() => {
    if (scale <= 1.001 && (offset.x !== 0 || offset.y !== 0)) {
      onZoomChange(scale, { x: 0, y: 0 });
    }
  }, [scale, offset.x, offset.y, onZoomChange]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      // Check double-tap on touch/mouse
      const now = Date.now();
      const prevTap = lastTapRef.current;
      if (
        prevTap &&
        now - prevTap.time < 280 &&
        Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 28
      ) {
        lastTapRef.current = null;
        if (scale > 1.05) {
          onZoomChange(1, { x: 0, y: 0 });
        } else {
          zoomAroundPoint(2.5, e.clientX, e.clientY);
        }
        return;
      }
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };

      panStartRef.current = {
        pointerX: e.clientX,
        pointerY: e.clientY,
        originX: offset.x,
        originY: offset.y,
      };
      pinchRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      pinchRef.current = {
        startDist: Math.max(1, dist),
        startScale: scale,
        prevMid: mid,
      };
      panStartRef.current = null;
      lastTapRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };

      const targetScale = pinchRef.current.startScale * (dist / pinchRef.current.startDist);
      const panDelta = {
        x: mid.x - pinchRef.current.prevMid.x,
        y: mid.y - pinchRef.current.prevMid.y,
      };
      pinchRef.current.prevMid = mid;
      zoomAroundPoint(targetScale, mid.x, mid.y, panDelta);
      return;
    }

    if (pointersRef.current.size === 1 && panStartRef.current && scale > 1.001) {
      const dx = e.clientX - panStartRef.current.pointerX;
      const dy = e.clientY - panStartRef.current.pointerY;
      const next = clampOffset(scale, {
        x: panStartRef.current.originX + dx,
        y: panStartRef.current.originY + dy,
      });
      onZoomChange(scale, next);
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0];
      panStartRef.current = {
        pointerX: remaining.x,
        pointerY: remaining.y,
        originX: offset.x,
        originY: offset.y,
      };
    } else if (pointersRef.current.size === 0) {
      panStartRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    zoomAroundPoint(scale * factor, e.clientX, e.clientY);
  };

  const useNativeLayoutScale = Math.abs(scale - 1) > 0.001 && baseSize !== null;

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onWheel={handleWheel}
      className={`w-full h-full relative flex items-center justify-center overflow-hidden touch-none select-none ${
        scale > 1.001 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
      } ${className}`}
    >
      <div
        ref={contentRef}
        style={
          useNativeLayoutScale
            ? {
                width: `${Math.round(baseSize.w * scale)}px`,
                height: `${Math.round(baseSize.h * scale)}px`,
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
              }
            : {
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
                transformOrigin: 'center center',
              }
        }
        className={
          useNativeLayoutScale
            ? 'shrink-0 inline-flex items-center justify-center [&>img]:w-full [&>img]:h-full [&>img]:max-w-none [&>img]:max-h-none'
            : 'inline-flex items-center justify-center max-w-full max-h-full'
        }
      >
        {children}
      </div>
    </div>
  );
}
