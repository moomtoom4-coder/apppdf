import { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBytes, pdfjsLib } from '../utils/pdfUtils';

interface PdfPreviewModalProps {
  pdfSource: Uint8Array | File;
  fileName: string;
  fileSize: number;
  onShare: () => void;
  onDownload: () => void;
  onClose: () => void;
}

export function PdfPreviewModal({
  pdfSource,
  fileName,
  fileSize,
  onShare,
  onDownload,
  onClose,
}: PdfPreviewModalProps) {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pageUrl, setPageUrl] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);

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
        setCurrentPage(1);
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
        const viewport = page.getViewport({ scale: 1.75 });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        if (cancelled) return;

        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.92)
        );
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
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && currentPage > 1) setCurrentPage((p) => p - 1);
      else if (e.key === 'ArrowRight' && currentPage < totalPages) setCurrentPage((p) => p + 1);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [currentPage, totalPages, onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ពិនិត្យមើលឯកសារ PDF ពេញ"
      className="fixed inset-0 z-50 bg-slate-950/95 text-white flex flex-col"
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
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            aria-label="បង្រួម"
            className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono tabular-nums px-1 min-w-[44px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
            aria-label="ពង្រីក"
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

      {/* Page Stage */}
      <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-auto p-4">
        {currentPage > 1 && (
          <button
            type="button"
            onClick={() => setCurrentPage((p) => p - 1)}
            aria-label="ទំព័រមុន"
            className="fixed left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 flex items-center justify-center"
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
            <img
              src={pageUrl}
              alt={`${fileName} ទំព័រទី ${currentPage}`}
              referrerPolicy="no-referrer"
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
              className="max-w-full max-h-[72vh] object-contain rounded shadow-lg transition-transform duration-150"
            />
          )
        )}

        {currentPage < totalPages && (
          <button
            type="button"
            onClick={() => setCurrentPage((p) => p + 1)}
            aria-label="ទំព័របន្ទាប់"
            className="fixed right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 flex items-center justify-center"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Action Bar */}
      <div className="bg-slate-900 border-t border-slate-800 px-4 py-3 shrink-0 pb-safe">
        <div className="max-w-xl mx-auto flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onShare}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
          >
            <Share2 className="w-4 h-4" />
            <span>ចែករំលែក PDF (Telegram / កម្មវិធីផ្សេងៗ)</span>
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
  );
}
