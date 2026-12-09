import { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  CheckCircle2,
  Download,
  Edit3,
  FileArchive,
  FileImage,
  FilePlus2,
  FileText,
  RefreshCw,
  Share2,
  Trash2,
  ZoomIn,
} from 'lucide-react';
import { ColorTonePreset, RenderedPageItem, SavedFileRecord, ToastType } from '../types';
import {
  formatBytes,
  getSafePdfRenderScale,
  pdfjsLib,
  triggerFileDownload,
} from '../utils/pdfUtils';
import { applyToneAndAdjustments, COLOR_TONE_OPTIONS } from '../utils/scanUtils';
import { buildFileFromData, shareFilesNative } from '../utils/shareUtils';
import { DropZone } from './DropZone';
import { FullscreenPreviewModal, PreviewGalleryItem } from './FullscreenPreviewModal';
import { EditedImageOutput, ImageEditorModal } from './ImageEditorModal';
import { ShareSheetModal } from './ShareSheetModal';

interface PdfToImageTabProps {
  resetNonce?: number;
  onOpenNewWorkModal?: () => void;
  onNotify: (message: string, type?: ToastType) => void;
  onSaveRecord: (record: SavedFileRecord) => Promise<void>;
  onDeleteSavedRecord: (id: string) => Promise<void>;
}

export function PdfToImageTab({
  resetNonce,
  onOpenNewWorkModal,
  onNotify,
  onSaveRecord,
  onDeleteSavedRecord,
}: PdfToImageTabProps) {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [fileSize, setFileSize] = useState<number>(0);
  const [pageCount, setPageCount] = useState<number>(0);
  const [imgFormat, setImgFormat] = useState<'image/jpeg' | 'image/png'>('image/png');
  const [imgScale, setImgScale] = useState<number>(4.0);
  const [tonePreset, setTonePreset] = useState<ColorTonePreset>('normal');
  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [renderedPages, setRenderedPages] = useState<RenderedPageItem[]>([]);
  const [savedRecordId, setSavedRecordId] = useState<string | null>(null);

  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editorInitialTool, setEditorInitialTool] = useState<
    'transform' | 'crop' | 'highlight' | 'adjust'
  >('transform');
  const [sharePayload, setSharePayload] = useState<{ files: File[]; title: string } | null>(null);

  const pagesRef = useRef<RenderedPageItem[]>([]);
  pagesRef.current = renderedPages;

  useEffect(() => {
    return () => {
      pagesRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const clearRendered = useCallback(() => {
    setRenderedPages((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.url));
      return [];
    });
  }, []);

  const resetWorkspace = useCallback(() => {
    clearRendered();
    setPdfDoc(null);
    setFileName('');
    setFileSize(0);
    setPageCount(0);
    setImgFormat('image/png');
    setImgScale(4.0);
    setTonePreset('normal');
    setProgress({ current: 0, total: 0 });
    setSavedRecordId(null);
    setPreviewIndex(null);
    setEditingIndex(null);
  }, [clearRendered]);

  useEffect(() => {
    if (!resetNonce) return;
    resetWorkspace();
  }, [resetNonce, resetWorkspace]);

  const renderPages = async (
    doc: PDFDocumentProxy,
    baseName: string,
    format: 'image/jpeg' | 'image/png',
    scale: number,
    preset: ColorTonePreset
  ) => {
    clearRendered();
    setIsRendering(true);
    setProgress({ current: 0, total: doc.numPages });

    const ext = format === 'image/png' ? 'png' : 'jpg';
    const nextPages: RenderedPageItem[] = [];

    try {
      for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
        const page = await doc.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        const safeScale = getSafePdfRenderScale(baseViewport.width, baseViewport.height, scale);
        const viewport = page.getViewport({ scale: safeScale });

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable');

        canvas.width = viewport.width;
        canvas.height = viewport.height;

        if (format === 'image/jpeg' || preset !== 'normal') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        await page.render({ canvasContext: ctx, viewport, canvas }).promise;

        if (preset !== 'normal') {
          applyToneAndAdjustments(canvas, { preset });
        }

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Failed to render page'))),
            format,
            0.98
          );
        });
        canvas.width = 0;
        canvas.height = 0;

        const url = URL.createObjectURL(blob);
        const outFileName = `${baseName}_page_${pageNum}.${ext}`;

        const item: RenderedPageItem = {
          pageNum,
          blob,
          url,
          fileName: outFileName,
          size: blob.size,
        };
        nextPages.push(item);
        setRenderedPages([...nextPages]);
        setProgress({ current: pageNum, total: doc.numPages });
      }

      const zip = new JSZip();
      nextPages.forEach((item) => zip.file(item.fileName, item.blob));
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const newSavedId = `pdf2img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      await onSaveRecord({
        id: newSavedId,
        source: 'pdf2img',
        title: `${baseName} (${nextPages.length} រូបភាព)`,
        fileName: `${baseName}_images.zip`,
        mimeType: 'application/zip',
        size: zipBlob.size,
        pageCount: nextPages.length,
        createdAt: Date.now(),
        blob: zipBlob,
        extraImages: nextPages.map((p) => ({
          fileName: p.fileName,
          mimeType: format,
          size: p.size,
          blob: p.blob,
        })),
      });
      setSavedRecordId(newSavedId);

      onNotify(`បានបំប្លែង និងរក្សាទុក ${doc.numPages} ទំព័រលើវេបសាយរួចរាល់!`, 'success');
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការបំប្លែង PDF ទៅជារូបភាព!', 'error');
    } finally {
      setIsRendering(false);
    }
  };

  const handleFileSelected = async (files: FileList) => {
    const file = files[0];
    if (!file || file.type !== 'application/pdf') {
      onNotify('សូមជ្រើសរើសឯកសារប្រភេទ PDF ប៉ុណ្ណោះ!', 'error');
      return;
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const loadedDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const baseName = file.name.replace(/\.pdf$/i, '');

      setPdfDoc(loadedDoc);
      setFileName(file.name);
      setFileSize(file.size);
      setPageCount(loadedDoc.numPages);

      await renderPages(loadedDoc, baseName, imgFormat, imgScale, tonePreset);
    } catch (error) {
      console.error(error);
      onNotify('មិនអាចអានឯកសារ PDF នេះបានទេ (អាចមានជាប់លេខសម្ងាត់)!', 'error');
    }
  };

  const handleRerender = () => {
    if (!pdfDoc || isRendering) return;
    const baseName = fileName.replace(/\.pdf$/i, '');
    renderPages(pdfDoc, baseName, imgFormat, imgScale, tonePreset);
  };

  const syncUpdatedPagesToSaved = async (updatedPages: RenderedPageItem[]) => {
    if (!savedRecordId || updatedPages.length === 0) return;
    const baseName = fileName.replace(/\.pdf$/i, '') || 'document';
    const zip = new JSZip();
    updatedPages.forEach((p) => zip.file(p.fileName, p.blob));
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    await onSaveRecord({
      id: savedRecordId,
      source: 'pdf2img',
      title: `${baseName} (${updatedPages.length} រូបភាព)`,
      fileName: `${baseName}_images.zip`,
      mimeType: 'application/zip',
      size: zipBlob.size,
      pageCount: updatedPages.length,
      createdAt: Date.now(),
      blob: zipBlob,
      extraImages: updatedPages.map((p) => ({
        fileName: p.fileName,
        mimeType: p.blob.type || imgFormat,
        size: p.size,
        blob: p.blob,
      })),
    });
  };

  const handleSaveEditedPage = (index: number, output: EditedImageOutput) => {
    const updated = renderedPages.map((item, idx) => {
      if (idx !== index) return item;
      URL.revokeObjectURL(item.url);
      return {
        ...item,
        blob: output.blob,
        url: output.url,
        fileName: output.fileName,
        size: output.size,
      };
    });
    setRenderedPages(updated);
    setEditingIndex(null);
    void syncUpdatedPagesToSaved(updated);
  };

  const handleReplacePageImage = (index: number, newFile: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(newFile.type)) {
      onNotify('សូមជ្រើសរើសឯកសាររូបភាព JPG, PNG ឬ WebP ប៉ុណ្ណោះ!', 'error');
      return;
    }
    const updated = renderedPages.map((item, idx) => {
      if (idx !== index) return item;
      URL.revokeObjectURL(item.url);
      return {
        ...item,
        blob: newFile,
        url: URL.createObjectURL(newFile),
        fileName: newFile.name,
        size: newFile.size,
      };
    });
    setRenderedPages(updated);
    void syncUpdatedPagesToSaved(updated);
    onNotify('បានផ្លាស់ប្តូររូបភាពទំព័រនេះរួចរាល់!', 'success');
  };

  const handleShareFiles = async (files: File[], title: string) => {
    const res = await shareFilesNative({ files, title, text: title }, onNotify);
    if (res === 'unsupported') {
      setSharePayload({ files, title });
    }
  };

  const buildZipBlob = async () => {
    const zip = new JSZip();
    renderedPages.forEach((item) => {
      zip.file(item.fileName, item.blob);
    });
    return zip.generateAsync({ type: 'blob' });
  };

  const handleDownloadAllZip = async () => {
    if (renderedPages.length === 0) return;
    onNotify('កំពុងខ្ចប់រូបភាពជាឯកសារ ZIP...', 'info');
    try {
      const content = await buildZipBlob();
      const baseName = fileName.replace(/\.pdf$/i, '') || 'document';
      triggerFileDownload(content, `${baseName}_images.zip`, 'application/zip');
      onNotify('ទាញយកឯកសារ ZIP បានជោគជ័យ!', 'success');
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការបង្កើត ZIP!', 'error');
    }
  };

  const handleShareAllZip = async () => {
    if (renderedPages.length === 0) return;
    onNotify('កំពុងរៀបចំឯកសារ ZIP សម្រាប់ចែករំលែក...', 'info');
    try {
      const content = await buildZipBlob();
      const baseName = fileName.replace(/\.pdf$/i, '') || 'document';
      const zipFile = buildFileFromData(content, `${baseName}_images.zip`, 'application/zip');
      await handleShareFiles([zipFile], zipFile.name);
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការបង្កើត ZIP!', 'error');
    }
  };

  const progressPercent =
    progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  const galleryItems: PreviewGalleryItem[] = renderedPages.map((p) => ({
    id: `page-${p.pageNum}`,
    url: p.url,
    name: p.fileName,
    size: p.size,
    label: `ទំព័រទី ${p.pageNum} — ${p.fileName}`,
  }));

  return (
    <section
      aria-labelledby="pdf2img-heading"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-8 transition-colors"
    >
      <div className="max-w-2xl mx-auto text-center mb-6">
        <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 mb-2.5 sm:hidden">
          <FileImage className="w-5 h-5" />
        </div>
        <h2
          id="pdf2img-heading"
          className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white mb-1.5"
        >
          ប្តូរពីឯកសារ PDF ទៅជារូបភាព
        </h2>
        <p className="text-slate-600 dark:text-slate-400 text-xs sm:text-sm leading-relaxed">
          បំប្លែងគ្រប់ទំព័រនៃឯកសារ PDF ពិនិត្យមើលពេញ កែសម្រួលរូបភាព រួចទាញយក ឬចែករំលែកទៅ Telegram។
        </p>
      </div>

      <DropZone
        accept="application/pdf"
        onFilesSelected={handleFileSelected}
        title="ចុចទីនេះ ឬទាញឯកសារ PDF មកទម្លាក់"
        subtitle="គាំទ្រឯកសារ .PDF គ្រប់ទំហំ"
        accentColor="indigo"
        icon={<FileText className="w-6 h-6 sm:w-7 sm:h-7" />}
      />

      {onOpenNewWorkModal && !pdfDoc && (
        <div className="mt-3.5 flex justify-center">
          <button
            type="button"
            onClick={onOpenNewWorkModal}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4 shrink-0" />
            <span>បង្កើត ការងារថ្មី</span>
          </button>
        </div>
      )}

      {pdfDoc && (
        <div className="mt-7 pt-7 border-t border-slate-200 dark:border-slate-800 space-y-5">
          {/* File Metadata & Format Settings */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 shrink-0 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-slate-900 dark:text-white text-sm truncate">
                  {fileName}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  ចំនួន {pageCount} ទំព័រ · {formatBytes(fileSize)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2.5">
              <select
                aria-label="ប្រភេទរូបភាព"
                value={imgFormat}
                onChange={(e) => setImgFormat(e.target.value as 'image/jpeg' | 'image/png')}
                className="min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                <option value="image/png">PNG ច្បាស់បំផុត (ឥតបាត់គុណភាព)</option>
                <option value="image/jpeg">JPG គុណភាពខ្ពស់ (98%)</option>
              </select>

              <select
                aria-label="កម្រិតភាពច្បាស់"
                value={imgScale}
                onChange={(e) => setImgScale(Number(e.target.value))}
                className="min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                <option value={2.0}>ច្បាស់ល្អ (2.0x)</option>
                <option value={3.0}>ច្បាស់ខ្ពស់ (3.0x HD)</option>
                <option value={4.0}>ច្បាស់បំផុត (4.0x Ultra HD)</option>
                <option value={5.0}>ច្បាស់អតិបរមា (5.0x អក្សរតូចៗ)</option>
              </select>

              <select
                aria-label="ជម្រើសពណ៌ច្បាស់"
                value={tonePreset}
                onChange={(e) => setTonePreset(e.target.value as ColorTonePreset)}
                className="col-span-2 sm:col-span-1 min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                {COLOR_TONE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleRerender}
                disabled={isRendering}
                className="min-h-[40px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${isRendering ? 'animate-spin' : ''}`} />
                <span>បំប្លែងឡើងវិញ</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  resetWorkspace();
                  onNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
                }}
                className="min-h-[40px] px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>ការងារថ្មី</span>
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          {isRendering && (
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums">
                <span>កំពុងដំណើរការបំប្លែងទំព័រ...</span>
                <span>
                  {progressPercent}% ({progress.current}/{progress.total})
                </span>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-indigo-600 dark:bg-indigo-500 h-2 rounded-full transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Batch Action Header */}
          {!isRendering && renderedPages.length > 0 && (
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-3.5">
              <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  បានបំប្លែង {renderedPages.length} ទំព័រ · រក្សាទុកលើវេបសាយរួចរាល់ (ទុកសិន)
                </span>
              </div>
              <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2 w-full lg:w-auto">
                <button
                  type="button"
                  onClick={handleShareAllZip}
                  className="min-h-[40px] px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4" />
                  <span>ចែករំលែក</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadAllZip}
                  className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <FileArchive className="w-4 h-4" />
                  <span>ទាញយក ZIP</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (savedRecordId) {
                      await onDeleteSavedRecord(savedRecordId);
                      setSavedRecordId(null);
                    }
                    resetWorkspace();
                  }}
                  className="min-h-[40px] px-3.5 py-2 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>លុបចេញ</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetWorkspace();
                    onNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
                  }}
                  className="min-h-[40px] px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>ការងារថ្មី</span>
                </button>
              </div>
            </div>
          )}

          {/* Rendered Pages Grid */}
          {renderedPages.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
              {renderedPages.map((page, index) => (
                <div
                  key={page.pageNum}
                  className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col"
                >
                  <div className="flex items-center justify-between px-2.5 py-1.5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                      ទំព័រទី {page.pageNum}
                    </span>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                      {formatBytes(page.size)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewIndex(index)}
                    className="group aspect-[3/4] bg-slate-100 dark:bg-slate-950/70 relative overflow-hidden flex items-center justify-center p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-600"
                  >
                    <img
                      src={page.url}
                      alt={`ទំព័រទី ${page.pageNum}`}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain rounded shadow-xs"
                    />
                    <span className="absolute bottom-2 right-2 w-7 h-7 rounded-lg bg-slate-900/75 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <ZoomIn className="w-3.5 h-3.5" />
                    </span>
                  </button>

                  <div className="p-2 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditorInitialTool('transform');
                        setEditingIndex(index);
                      }}
                      title="កែសម្រួល · ស្កែន · ហាយឡាយ"
                      aria-label={`កែសម្រួលទំព័រទី ${page.pageNum}`}
                      className="min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">កែ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleShareFiles(
                          [buildFileFromData(page.blob, page.fileName, imgFormat)],
                          page.fileName
                        )
                      }
                      title="ចែករំលែក"
                      aria-label={`ចែករំលែកទំព័រទី ${page.pageNum}`}
                      className="min-h-[36px] rounded-lg bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/70 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">ផ្ញើ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerFileDownload(page.blob, page.fileName, imgFormat)
                      }
                      title="ទាញយក"
                      aria-label={`ទាញយកទំព័រទី ${page.pageNum}`}
                      className="min-h-[36px] rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-600 dark:hover:bg-blue-600 text-blue-700 dark:text-blue-300 hover:text-white dark:hover:text-white text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">យក</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {previewIndex !== null && renderedPages[previewIndex] && (
        <FullscreenPreviewModal
          items={galleryItems}
          currentIndex={previewIndex}
          onChangeIndex={setPreviewIndex}
          onClose={() => setPreviewIndex(null)}
          onHighlight={(idx) => {
            setPreviewIndex(null);
            setEditorInitialTool('highlight');
            setEditingIndex(idx);
          }}
          onEdit={(idx) => {
            setPreviewIndex(null);
            setEditorInitialTool('transform');
            setEditingIndex(idx);
          }}
          onReplace={handleReplacePageImage}
          onShare={(idx) => {
            const target = renderedPages[idx];
            if (target) {
              handleShareFiles(
                [buildFileFromData(target.blob, target.fileName, imgFormat)],
                target.fileName
              );
            }
          }}
          onDownload={(idx) => {
            const target = renderedPages[idx];
            if (target) triggerFileDownload(target.blob, target.fileName, imgFormat);
          }}
        />
      )}

      {editingIndex !== null && renderedPages[editingIndex] && (
        <ImageEditorModal
          imageUrl={renderedPages[editingIndex].url}
          fileName={renderedPages[editingIndex].fileName}
          mimeType={imgFormat}
          initialTool={editorInitialTool}
          onSave={(out) => handleSaveEditedPage(editingIndex, out)}
          onReplace={(newFile) => handleReplacePageImage(editingIndex, newFile)}
          onClose={() => setEditingIndex(null)}
          onNotify={onNotify}
        />
      )}

      {sharePayload && (
        <ShareSheetModal
          files={sharePayload.files}
          title={sharePayload.title}
          onClose={() => setSharePayload(null)}
          onNotify={onNotify}
        />
      )}
    </section>
  );
}
