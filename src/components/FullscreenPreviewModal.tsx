import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Share2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBytes } from '../utils/pdfUtils';

export interface PreviewGalleryItem {
  id: string;
  url: string;
  name: string;
  size: number;
  label?: string;
}

interface FullscreenPreviewModalProps {
  items: PreviewGalleryItem[];
  currentIndex: number;
  onChangeIndex: (index: number) => void;
  onClose: () => void;
  onEdit?: (index: number) => void;
  onReplace?: (index: number, file: File) => void;
  onShare: (index: number) => void;
  onDownload: (index: number) => void;
}

export function FullscreenPreviewModal({
  items,
  currentIndex,
  onChangeIndex,
  onClose,
  onEdit,
  onReplace,
  onShare,
  onDownload,
}: FullscreenPreviewModalProps) {
  const [zoom, setZoom] = useState<number>(1);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const currentItem = items[currentIndex];

  useEffect(() => {
    setZoom(1);
  }, [currentIndex]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && currentIndex > 0) {
        onChangeIndex(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && currentIndex < items.length - 1) {
        onChangeIndex(currentIndex + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentIndex, items.length, onChangeIndex, onClose]);

  if (!currentItem) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ពិនិត្យមើលរូបភាពពេញ"
      className="fixed inset-0 z-50 bg-slate-950/95 text-white flex flex-col"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-bold truncate">
            {currentItem.label || currentItem.name}
          </h3>
          <p className="text-xs text-slate-400 tabular-nums truncate">
            {currentIndex + 1} / {items.length} · {formatBytes(currentItem.size)}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            aria-label="បង្រួមរូប"
            className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono tabular-nums px-1.5 min-w-[44px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
            aria-label="ពង្រីករូប"
            className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="បិទ"
            className="min-h-[38px] min-w-[38px] ml-1 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Viewport */}
      <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-auto p-4">
        {currentIndex > 0 && (
          <button
            type="button"
            onClick={() => onChangeIndex(currentIndex - 1)}
            aria-label="រូបមុន"
            className="fixed left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 flex items-center justify-center"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <div className="flex items-center justify-center min-w-full min-h-full">
          <img
            src={currentItem.url}
            alt={currentItem.name}
            referrerPolicy="no-referrer"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
            className="max-w-full max-h-[72vh] object-contain rounded transition-transform duration-150"
          />
        </div>

        {currentIndex < items.length - 1 && (
          <button
            type="button"
            onClick={() => onChangeIndex(currentIndex + 1)}
            aria-label="រូបបន្ទាប់"
            className="fixed right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 flex items-center justify-center"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Action Bar */}
      <div className="bg-slate-900 border-t border-slate-800 px-3 sm:px-6 py-3 shrink-0 pb-safe">
        <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-center gap-2">
          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(currentIndex)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
            >
              <Edit3 className="w-4 h-4" />
              <span>កែសម្រួលរូបភាព</span>
            </button>
          )}

          {onReplace && (
            <>
              <input
                ref={replaceInputRef}
                type="file"
                accept="image/jpeg, image/png, image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onReplace(currentIndex, file);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => replaceInputRef.current?.click()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
              >
                <Upload className="w-4 h-4" />
                <span>ផ្លាស់ប្តូររូប</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onShare(currentIndex)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
          >
            <Share2 className="w-4 h-4" />
            <span>ចែករំលែក</span>
          </button>

          <button
            type="button"
            onClick={() => onDownload(currentIndex)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>ទាញយក</span>
          </button>
        </div>
      </div>
    </div>
  );
}
