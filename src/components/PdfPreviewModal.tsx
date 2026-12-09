import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Loader2,
  RotateCcw,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ToastType } from '../types';
import {
  formatBytes,
  getSafePdfRenderScale,
  pdfjsLib,
  replacePdfPageWithImage,
} from '../utils/pdfUtils';
import { EditedImageOutput, ImageEditorModal } from './ImageEditorModal';
import { ZoomableViewport, ZoomOffset } from './ZoomableViewport';

interface PdfPreviewModalProps {
  pdfSource: Uint8Array | File;
  fileName: string;
  fileSize: number;
  onShare: () => void;
  onDownload: () => void;
  onUpdatePdf?: (nextBytes: Uint8Array) => Promise<void> | void;
  onNotify?: (message: string, type?: ToastType) => void;
  onClose: () => void;
}

export function PdfPreviewModal({
  pdfSource,
  fileName,
  fileSize,
  onShare,
  onDownload,
  onUpdatePdf,
  onNotify,
  onClose,
}: PdfPreviewModalProps) {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<ZoomOffset>({ x: 0, y: 0 });
  const [pageUrl, setPageUrl] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [isEditingPage, setIsEditingPage] = useState(false);

  const preservePageRef = useRef<number | null>(null);

  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [currentPage]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      try {
        const buffer =
          pdfSource instanceof File
            ? await pdfSource.arrayBuffer()
            : pdfSource.slice().buffer;
        const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setTotalPages(doc.numPages);
        const targetPage = preservePageRef.current
          ? Math.min(doc.numPages, Math.max(1, preservePageRef.current))
          : 1;
        preservePageRef.current = null;
        setCurrentPage(targetPage);
      } catch (error) {
        console.error('Failed to preview PDF:', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [pdfSource]);

  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    let createdUrl = '';

    const render = async () => {
      setIsLoading(true);
      try {
        const page = await pdfDoc.getPage(currentPage);
        // Render at safe Ultra-HD 4.0x lossless PNG so zoomed Khmer & Latin text stays sharp up to 500%
        const baseViewport = page.getViewport({ scale: 1 });
        const safeScale = getSafePdfRenderScale(baseViewport.width, baseViewport.height, 4.0);
        const viewport = page.getViewport({ scale: safeScale });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        if (cancelled) {
          canvas.width = 0;
          canvas.height = 0;
          return;
        }

        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/png')
        );
        canvas.width = 0;
        canvas.height = 0;
        if (!blob || cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setPageUrl(createdUrl);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    render();
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [pdfDoc, currentPage]);

  useEffect(() => {
    if (isEditingPage) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && currentPage > 1) setCurrentPage((p) => p - 1);
      else if (e.key === 'ArrowRight' && currentPage < totalPages) setCurrentPage((p) => p + 1);
      else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => {
          const next = Math.max(0.5, Number((z - 0.25).toFixed(2)));
          if (next <= 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        setZoom(1);
        setOffset({ x: 0, y: 0 });
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [currentPage, totalPages, onClose, isEditingPage]);

  const handleSaveEditedPage = async (output: EditedImageOutput) => {
    if (!onUpdatePdf) return;
    setIsEditingPage(false);
    setIsLoading(true);
    preservePageRef.current = currentPage;
    try {
      const nextBytes = await replacePdfPageWithImage(pdfSource, currentPage, output.blob);
      await onUpdatePdf(nextBytes);
      onNotify?.('បានរក្សាទុកការកែសម្រួលទំព័រ PDF រួចរាល់!', 'success');
    } catch (error) {
      console.error('Failed to update PDF page:', error);
      preservePageRef.current = null;
      setIsLoading(false);
      onNotify?.('មានបញ្ហាក្នុងការរក្សាទុកការកែសម្រួលទំព័រ PDF!', 'error');
    } finally {
      URL.revokeObjectURL(output.url);
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ពិនិត្យមើលឯកសារ PDF ពេញ"
        className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col"
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold truncate">{fileName}</h3>
            <p className="text-xs text-slate-400 tabular-nums truncate">
              ទំព័រទី {currentPage} / {totalPages || 1} · {formatBytes(fileSize)}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = Math.max(0.5, Number((zoom - 0.25).toFixed(2)));
                setZoom(next);
                if (next <= 1) setOffset({ x: 0, y: 0 });
              }}
              disabled={zoom <= 0.5}
              aria-label="បង្រួម"
              className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              title="កំណត់ 100% វិញ"
              className="min-h-[38px] rounded-lg hover:bg-slate-800 text-xs font-mono tabular-nums px-2 min-w-[52px] text-center"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))))}
              disabled={zoom >= 5}
              aria-label="ពង្រីក"
              className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {Math.abs(zoom - 1) > 0.05 && (
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setOffset({ x: 0, y: 0 });
                }}
                aria-label="កំណត់ទំហំដើម"
                title="កំណត់ទំហំដើម"
                className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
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

        {/* Page Stage */}
        <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden p-3 sm:p-4">
          {currentPage > 1 && (
            <button
              type="button"
              onClick={() => setCurrentPage((p) => p - 1)}
              aria-label="ទំព័រមុន"
              className="fixed left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 flex items-center justify-center"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          {isLoading ? (
            <div className="flex flex-col items-center gap-2 text-slate-300 text-sm">
              <Loader2 className="w-7 h-7 animate-spin" />
              <span>កំពុងផ្ទុកទំព័រ PDF...</span>
            </div>
          ) : (
            pageUrl && (
              <ZoomableViewport
                scale={zoom}
                offset={offset}
                onZoomChange={(nextScale, nextOffset) => {
                  setZoom(nextScale);
                  setOffset(nextOffset);
                }}
              >
                <img
                  src={pageUrl}
                  alt={`${fileName} ទំព័រទី ${currentPage}`}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[72vh] object-contain rounded shadow-lg select-none"
                />
              </ZoomableViewport>
            )
          )}

          {currentPage < totalPages && (
            <button
              type="button"
              onClick={() => setCurrentPage((p) => p + 1)}
              aria-label="ទំព័របន្ទាប់"
              className="fixed right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 flex items-center justify-center"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Bottom Action Bar */}
        <div className="bg-slate-900 border-t border-slate-800 px-4 py-3 shrink-0 pb-safe">
          <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-center gap-2.5">
            {onUpdatePdf && pageUrl && (
              <button
                type="button"
                disabled={isLoading}
                onClick={() => setIsEditingPage(true)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-2"
              >
                <Edit3 className="w-4 h-4" />
                <span>កែ &amp; ហាយឡាយទំព័រនេះ</span>
              </button>
            )}
            <button
              type="button"
              onClick={onShare}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
            >
              <Share2 className="w-4 h-4" />
              <span>ចែករំលែក PDF</span>
            </button>
            <button
              type="button"
              onClick={onDownload}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>ទាញយក PDF</span>
            </button>
          </div>
        </div>
      </div>

      {isEditingPage && pageUrl && (
        <ImageEditorModal
          imageUrl={pageUrl}
          fileName={`${fileName.replace(/\.pdf$/i, '')}_page_${currentPage}.png`}
          mimeType="image/png"
          allowReplace={false}
          initialTool="transform"
          onSave={(output) => void handleSaveEditedPage(output)}
          onClose={() => setIsEditingPage(false)}
          onNotify={onNotify ?? (() => {})}
        />
      )}
    </>
  );
}
