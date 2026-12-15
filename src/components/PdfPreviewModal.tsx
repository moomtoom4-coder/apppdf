import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FilePlus2,
  LayoutGrid,
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  Share2,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ToastType } from '../types';
import {
  deletePdfPage,
  formatBytes,
  getPdfJs,
  getSafePdfRenderScale,
  insertBlankPageInPdf,
  mapWithConcurrency,
  replacePdfPageWithImage,
  rotatePdfPage,
} from '../utils/pdfUtils';
import { EditedImageOutput, ImageEditorModal } from './ImageEditorModal';
import { ZoomableViewport, ZoomOffset } from './ZoomableViewport';

interface PdfPreviewModalProps {
  pdfSource: Uint8Array | File;
  fileName: string;
  fileSize: number;
  initialView?: 'single' | 'grid';
  onShare: () => void;
  onDownload: () => void;
  onUpdatePdf?: (nextBytes: Uint8Array, nextPageCount: number) => Promise<void> | void;
  onNotify?: (message: string, type?: ToastType) => void;
  onClose: () => void;
}

export function PdfPreviewModal({
  pdfSource,
  fileName,
  fileSize,
  initialView = 'single',
  onShare,
  onDownload,
  onUpdatePdf,
  onNotify,
  onClose,
}: PdfPreviewModalProps) {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [viewMode, setViewMode] = useState<'single' | 'grid'>(initialView);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<ZoomOffset>({ x: 0, y: 0 });
  const [pageUrl, setPageUrl] = useState<string>('');
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [isEditingPage, setIsEditingPage] = useState(false);

  const preservePageRef = useRef<number | null>(null);
  const thumbsRef = useRef<Record<number, string>>({});
  const thumbDocRef = useRef<PDFDocumentProxy | null>(null);
  thumbsRef.current = thumbnails;

  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [currentPage]);

  useEffect(() => {
    return () => {
      Object.values(thumbsRef.current).forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      try {
        const [pdfjsLib, buffer] = await Promise.all([
          getPdfJs(),
          pdfSource instanceof File
            ? pdfSource.arrayBuffer()
            : Promise.resolve(pdfSource.slice().buffer),
        ]);
        const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
        if (cancelled) return;

        // Clear cached thumbnails only when a new pdfDoc is loaded
        if (thumbDocRef.current !== doc) {
          Object.values(thumbsRef.current).forEach((u) => URL.revokeObjectURL(u));
          setThumbnails({});
          thumbDocRef.current = null;
        }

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

  // Progressive 2-stage page render: fast 1.5x preview first (~50ms), then seamless 4.0x Ultra-HD PNG upgrade
  useEffect(() => {
    if (!pdfDoc || viewMode !== 'single') return;
    let cancelled = false;
    const createdUrls: string[] = [];

    const renderScalePass = async (
      page: Awaited<ReturnType<PDFDocumentProxy['getPage']>>,
      requestedScale: number,
      mime: 'image/jpeg' | 'image/png',
      quality?: number
    ): Promise<string | null> => {
      const baseViewport = page.getViewport({ scale: 1 });
      const safeScale = getSafePdfRenderScale(
        baseViewport.width,
        baseViewport.height,
        requestedScale
      );
      const viewport = page.getViewport({ scale: safeScale });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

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
        return null;
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mime, quality)
      );
      canvas.width = 0;
      canvas.height = 0;
      if (!blob || cancelled) return null;

      const url = URL.createObjectURL(blob);
      createdUrls.push(url);
      return url;
    };

    const render = async () => {
      setIsLoading(true);
      try {
        const safePageNum = Math.min(pdfDoc.numPages, Math.max(1, currentPage));
        const page = await pdfDoc.getPage(safePageNum);

        // Stage 1: instant fast preview so switching/opening pages has near-zero wait
        const fastUrl = await renderScalePass(page, 1.5, 'image/jpeg', 0.86);
        if (cancelled) return;
        if (fastUrl) {
          setPageUrl(fastUrl);
          setIsLoading(false);
        }

        // Stage 2: seamless Ultra-HD 4.0x lossless PNG upgrade in background
        const hdUrl = await renderScalePass(page, 4.0, 'image/png');
        if (cancelled) return;
        if (hdUrl) {
          setPageUrl(hdUrl);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void render();
    return () => {
      cancelled = true;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [pdfDoc, currentPage, viewMode]);

  // Grid-mode fast parallel thumbnails (cached for the active pdfDoc)
  useEffect(() => {
    if (!pdfDoc || viewMode !== 'grid') return;
    if (thumbDocRef.current === pdfDoc && Object.keys(thumbsRef.current).length >= pdfDoc.numPages) {
      return;
    }

    let cancelled = false;
    thumbDocRef.current = pdfDoc;
    const pageNumbers = Array.from({ length: pdfDoc.numPages }, (_, idx) => idx + 1);

    const renderThumb = async (pageNum: number) => {
      if (cancelled || thumbsRef.current[pageNum]) return;
      try {
        const page = await pdfDoc.getPage(pageNum);
        const base = page.getViewport({ scale: 1 });
        const targetScale = Math.min(0.65, 220 / Math.max(1, base.width));
        const viewport = page.getViewport({ scale: Math.max(0.2, targetScale) });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;

        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.78)
        );
        canvas.width = 0;
        canvas.height = 0;

        if (!blob || cancelled) return;
        const url = URL.createObjectURL(blob);
        setThumbnails((prev) => ({ ...prev, [pageNum]: url }));
      } catch (err) {
        console.error(`Thumb render failed on page ${pageNum}:`, err);
      }
    };

    void mapWithConcurrency(pageNumbers, 3, renderThumb);
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, viewMode]);

  useEffect(() => {
    if (isEditingPage) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (viewMode === 'single') {
        if (e.key === 'ArrowLeft' && currentPage > 1) setCurrentPage((p) => p - 1);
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
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [currentPage, totalPages, onClose, isEditingPage, viewMode]);

  const handleSaveEditedPage = async (output: EditedImageOutput) => {
    if (!onUpdatePdf || isMutating) return;
    setIsEditingPage(false);
    setIsMutating(true);
    preservePageRef.current = currentPage;
    try {
      const nextBytes = await replacePdfPageWithImage(pdfSource, currentPage, output.blob);
      await onUpdatePdf(nextBytes, totalPages || 1);
      onNotify?.('បានរក្សាទុកការកែសម្រួលទំព័រ PDF រួចរាល់!', 'success');
    } catch (error) {
      console.error('Failed to update PDF page:', error);
      preservePageRef.current = null;
      onNotify?.('មានបញ្ហាក្នុងការរក្សាទុកការកែសម្រួលទំព័រ PDF!', 'error');
    } finally {
      setIsMutating(false);
      URL.revokeObjectURL(output.url);
    }
  };

  const handleRotatePage = async (pageNum: number) => {
    if (!onUpdatePdf || isMutating) return;
    setIsMutating(true);
    preservePageRef.current = viewMode === 'single' ? pageNum : currentPage;
    try {
      const { bytes, pageCount } = await rotatePdfPage(pdfSource, pageNum, 90);
      await onUpdatePdf(bytes, pageCount);
      onNotify?.(`បានបង្វិលទំព័រទី ${pageNum} (90°) រួចរាល់!`, 'success');
    } catch (error) {
      console.error(error);
      preservePageRef.current = null;
      onNotify?.('មិនអាចបង្វិលទំព័រនេះបានទេ!', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleInsertBlankPage = async (afterPageNum: number) => {
    if (!onUpdatePdf || isMutating) return;
    setIsMutating(true);
    preservePageRef.current = afterPageNum + 1;
    try {
      const { bytes, pageCount } = await insertBlankPageInPdf(pdfSource, afterPageNum);
      await onUpdatePdf(bytes, pageCount);
      onNotify?.(`បានបន្ថែមទំព័រទទេថ្មី (ទំព័រទី ${afterPageNum + 1}) រួចរាល់!`, 'success');
    } catch (error) {
      console.error(error);
      preservePageRef.current = null;
      onNotify?.('មិនអាចបន្ថែមទំព័រទទេបានទេ!', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleDeletePage = async (pageNum: number) => {
    if (!onUpdatePdf || isMutating) return;
    if (totalPages <= 1) {
      onNotify?.('មិនអាចលុបទំព័រតែមួយគត់ចុងក្រោយបានទេ!', 'warning');
      return;
    }
    setIsMutating(true);
    preservePageRef.current = Math.max(1, Math.min(totalPages - 1, pageNum));
    try {
      const { bytes, pageCount } = await deletePdfPage(pdfSource, pageNum);
      await onUpdatePdf(bytes, pageCount);
      onNotify?.(`បានលុបទំព័រទី ${pageNum} ចេញរួចរាល់!`, 'info');
    } catch (error) {
      console.error(error);
      preservePageRef.current = null;
      const msg = error instanceof Error ? error.message : 'មិនអាចលុបទំព័រនេះបានទេ!';
      onNotify?.(msg, 'error');
    } finally {
      setIsMutating(false);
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
        <div className="flex items-center justify-between gap-2.5 px-3 sm:px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold truncate">{fileName}</h3>
            <p className="text-xs text-slate-400 tabular-nums truncate">
              {viewMode === 'grid'
                ? `គ្រប់គ្រងទំព័រសរុប ${totalPages || 1} ទំព័រ · ${formatBytes(fileSize)}`
                : `ទំព័រទី ${currentPage} / ${totalPages || 1} · ${formatBytes(fileSize)}`}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'single' ? 'grid' : 'single'))}
              className={`min-h-[38px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                viewMode === 'grid'
                  ? 'bg-teal-600 hover:bg-teal-700 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
              }`}
            >
              {viewMode === 'grid' ? (
                <>
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                  <span>មើលពេញ</span>
                </>
              ) : (
                <>
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden xs:inline sm:inline">ទំព័រទាំងអស់ ({totalPages || 1})</span>
                </>
              )}
            </button>

            {viewMode === 'single' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.max(0.5, Number((zoom - 0.25).toFixed(2)));
                    setZoom(next);
                    if (next <= 1) setOffset({ x: 0, y: 0 });
                  }}
                  disabled={zoom <= 0.5}
                  aria-label="បង្រួម"
                  className="min-h-[38px] min-w-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center"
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
                  className="min-h-[38px] rounded-lg hover:bg-slate-800 text-xs font-mono tabular-nums px-1.5 min-w-[46px] text-center"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))))}
                  disabled={zoom >= 5}
                  aria-label="ពង្រីក"
                  className="min-h-[38px] min-w-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center"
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
                    className="hidden sm:flex min-h-[38px] min-w-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 items-center justify-center"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="បិទ"
              className="min-h-[38px] min-w-[38px] ml-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        {viewMode === 'single' ? (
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

            {isLoading || isMutating ? (
              <div className="flex flex-col items-center gap-2 text-slate-300 text-sm text-center">
                <Loader2 className="w-7 h-7 animate-spin" />
                <span>
                  {isMutating
                    ? 'សូមរង់ចាំបន្តិច... កំពុងកែប្រែទំព័រ PDF'
                    : 'សូមរង់ចាំបន្តិច... កំពុងផ្ទុកទំព័រ PDF'}
                </span>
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
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="max-w-full max-h-[70vh] object-contain rounded shadow-lg select-none"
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
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
            <div className="max-w-5xl mx-auto space-y-4">
              {onUpdatePdf && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-xl p-3">
                  <span className="text-xs sm:text-sm text-slate-300">
                    ចុចលើទំព័រដើម្បីមើលពេញ ឬប្រើប៊ូតុងខាងក្រោមទំព័រនីមួយៗដើម្បី បង្វិល · បន្ថែមទំព័រទទេ · លុប
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => void handleInsertBlankPage(0)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>+ ទំព័រទទេនៅដើម</span>
                    </button>
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => void handleInsertBlankPage(totalPages)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>+ ទំព័រទទេនៅចុង</span>
                    </button>
                  </div>
                </div>
              )}

              {isMutating ? (
                <div className="py-16 flex flex-col items-center gap-2 text-slate-300 text-sm">
                  <Loader2 className="w-7 h-7 animate-spin" />
                  <span>សូមរង់ចាំបន្តិច... កំពុងកែប្រែទំព័រ PDF</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
                  {Array.from({ length: totalPages }, (_, idx) => {
                    const pageNum = idx + 1;
                    const thumbUrl = thumbnails[pageNum];
                    const isCurrent = pageNum === currentPage;

                    return (
                      <div
                        key={pageNum}
                        className={`rounded-xl border overflow-hidden flex flex-col bg-slate-900 ${
                          isCurrent ? 'border-teal-500' : 'border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-slate-800 text-xs">
                          <span className="font-bold tabular-nums">ទំព័រទី {pageNum}</span>
                          {onUpdatePdf && (
                            <button
                              type="button"
                              disabled={totalPages <= 1 || isMutating}
                              onClick={() => void handleDeletePage(pageNum)}
                              title={
                                totalPages <= 1
                                  ? 'មិនអាចលុបទំព័រតែមួយគត់បានទេ'
                                  : `លុបទំព័រទី ${pageNum}`
                              }
                              aria-label={`លុបទំព័រទី ${pageNum}`}
                              className="w-7 h-7 rounded-md text-slate-400 hover:bg-rose-950/70 hover:text-rose-400 disabled:opacity-30 flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setCurrentPage(pageNum);
                            setViewMode('single');
                          }}
                          className="aspect-[3/4] bg-slate-950 p-2 flex items-center justify-center hover:bg-slate-950/80 transition-colors"
                        >
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={`ទំព័រទី ${pageNum}`}
                              decoding="async"
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="max-w-full max-h-full object-contain rounded"
                            />
                          ) : (
                            <div className="flex flex-col items-center gap-1.5 text-slate-400">
                              <Loader2 className="w-5 h-5 animate-spin text-slate-500" />
                              <span className="text-[11px]">សូមរង់ចាំបន្តិច...</span>
                            </div>
                          )}
                        </button>

                        {onUpdatePdf && (
                          <div className="p-1.5 border-t border-slate-800 grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => void handleRotatePage(pageNum)}
                              className="min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                            >
                              <RotateCw className="w-3.5 h-3.5" />
                              <span>បង្វិល 90°</span>
                            </button>
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => void handleInsertBlankPage(pageNum)}
                              className="min-h-[34px] rounded-lg bg-teal-950/70 hover:bg-teal-900 text-teal-300 disabled:opacity-40 text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                            >
                              <FilePlus2 className="w-3.5 h-3.5" />
                              <span>+ទំព័រទទេ</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Bottom Action Bar */}
        <div className="bg-slate-900 border-t border-slate-800 px-3 sm:px-4 py-2.5 sm:py-3 shrink-0 pb-safe">
          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-center gap-2">
            {onUpdatePdf && viewMode === 'single' && (
              <>
                <button
                  type="button"
                  disabled={isLoading || isMutating}
                  onClick={() => void handleRotatePage(currentPage)}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCw className="w-4 h-4" />
                  <span>បង្វិល 90°</span>
                </button>
                <button
                  type="button"
                  disabled={isLoading || isMutating}
                  onClick={() => void handleInsertBlankPage(currentPage)}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>+ទំព័រទទេ</span>
                </button>
                <button
                  type="button"
                  disabled={isLoading || isMutating || totalPages <= 1}
                  onClick={() => void handleDeletePage(currentPage)}
                  title={totalPages <= 1 ? 'មិនអាចលុបទំព័រតែមួយគត់បានទេ' : 'លុបទំព័រនេះ'}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-rose-950/80 hover:bg-rose-900 text-rose-300 disabled:opacity-35 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>លុបទំព័រ</span>
                </button>
              </>
            )}
            {onUpdatePdf && viewMode === 'single' && pageUrl && (
              <button
                type="button"
                disabled={isLoading || isMutating}
                onClick={() => setIsEditingPage(true)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Edit3 className="w-4 h-4" />
                <span>កែ &amp; ហាយឡាយ</span>
              </button>
            )}
            <button
              type="button"
              onClick={onShare}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              <span>ចែករំលែក PDF</span>
            </button>
            <button
              type="button"
              onClick={onDownload}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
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
