import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  CheckCircle2,
  Download,
  Edit3,
  FileArchive,
  FileImage,
  FilePlus2,
  FileText,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  RotateCw,
  Share2,
  Trash2,
  ZoomIn,
} from 'lucide-react';
import { ColorTonePreset, RenderedPageItem, SavedFileRecord, ToastType } from '../types';
import {
  createBlankPageFile,
  formatBytes,
  getJsZip,
  getPdfJs,
  getSafePdfRenderScale,
  isPdfFile,
  mapWithConcurrency,
  rotateImageBlob90,
  triggerFileDownload,
} from '../utils/pdfUtils';
import { applyToneAndAdjustments, COLOR_TONE_OPTIONS } from '../utils/scanUtils';
import { buildFileFromData, shareFilesNative } from '../utils/shareUtils';
import { DropZone } from './DropZone';
import type { PreviewGalleryItem } from './FullscreenPreviewModal';
import type { EditedImageOutput } from './ImageEditorModal';
import { LoadingFallbackModal } from './LoadingFallbackModal';

const FullscreenPreviewModal = lazy(() =>
  import('./FullscreenPreviewModal').then((m) => ({ default: m.FullscreenPreviewModal }))
);
const ImageEditorModal = lazy(() =>
  import('./ImageEditorModal').then((m) => ({ default: m.ImageEditorModal }))
);
const PdfPreviewModal = lazy(() =>
  import('./PdfPreviewModal').then((m) => ({ default: m.PdfPreviewModal }))
);
const ShareSheetModal = lazy(() =>
  import('./ShareSheetModal').then((m) => ({ default: m.ShareSheetModal }))
);

interface PdfToImageTabProps {
  resetNonce?: number;
  onOpenNewWorkModal?: () => void;
  onNotify: (message: string, type?: ToastType) => void;
  onSaveRecord: (record: SavedFileRecord) => Promise<void>;
  onDeleteSavedRecord: (id: string) => Promise<void>;
}

interface LoadedPdfEntry {
  id: string;
  file: File;
  doc: PDFDocumentProxy;
  name: string;
  size: number;
  pageCount: number;
}

export function PdfToImageTab({
  resetNonce,
  onOpenNewWorkModal,
  onNotify,
  onSaveRecord,
  onDeleteSavedRecord,
}: PdfToImageTabProps) {
  const [loadedPdfs, setLoadedPdfs] = useState<LoadedPdfEntry[]>([]);
  const [imgFormat, setImgFormat] = useState<'image/jpeg' | 'image/png'>('image/png');
  const [imgScale, setImgScale] = useState<number>(4.0);
  const [tonePreset, setTonePreset] = useState<ColorTonePreset>('normal');
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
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
  const [organizingPdfId, setOrganizingPdfId] = useState<string | null>(null);
  const [sharePayload, setSharePayload] = useState<{ files: File[]; title: string } | null>(null);

  const addMorePdfRef = useRef<HTMLInputElement | null>(null);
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
    setLoadedPdfs([]);
    setImgFormat('image/png');
    setImgScale(4.0);
    setTonePreset('normal');
    setProgress({ current: 0, total: 0 });
    setSavedRecordId(null);
    setPreviewIndex(null);
    setEditingIndex(null);
    setOrganizingPdfId(null);
  }, [clearRendered]);

  useEffect(() => {
    if (!resetNonce) return;
    resetWorkspace();
  }, [resetNonce, resetWorkspace]);

  const totalSourcePages = loadedPdfs.reduce((sum, item) => sum + item.pageCount, 0);
  const totalSourceSize = loadedPdfs.reduce((sum, item) => sum + item.size, 0);

  const getBundleBaseName = useCallback((entries: LoadedPdfEntry[]) => {
    if (entries.length === 1) {
      return entries[0].name.replace(/\.pdf$/i, '') || 'document';
    }
    return `pdf_images_${entries.length}_files`;
  }, []);

  const renderAllPdfs = async (
    entries: LoadedPdfEntry[],
    format: 'image/jpeg' | 'image/png',
    scale: number,
    preset: ColorTonePreset
  ) => {
    if (entries.length === 0) return;
    clearRendered();
    setIsRendering(true);

    const grandTotalPages = entries.reduce((sum, e) => sum + e.doc.numPages, 0);
    setProgress({ current: 0, total: grandTotalPages });

    const ext = format === 'image/png' ? 'png' : 'jpg';
    const nextPages: RenderedPageItem[] = [];
    let processedCount = 0;

    try {
      for (const entry of entries) {
        const baseName = entry.name.replace(/\.pdf$/i, '') || 'document';
        for (let pageNum = 1; pageNum <= entry.doc.numPages; pageNum++) {
          const page = await entry.doc.getPage(pageNum);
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
          processedCount++;
          const outFileName =
            entries.length > 1
              ? `${baseName}_page_${pageNum}.${ext}`
              : `${baseName}_page_${pageNum}.${ext}`;

          const item: RenderedPageItem = {
            pageNum: processedCount,
            blob,
            url,
            fileName: outFileName,
            size: blob.size,
          };
          nextPages.push(item);
          setRenderedPages([...nextPages]);
          setProgress({ current: processedCount, total: grandTotalPages });
        }
      }

      const bundleBase = getBundleBaseName(entries);
      const JSZip = await getJsZip();
      const zip = new JSZip();
      nextPages.forEach((item) => zip.file(item.fileName, item.blob));
      const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      const newSavedId = `pdf2img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      await onSaveRecord({
        id: newSavedId,
        source: 'pdf2img',
        title: `${bundleBase} (${nextPages.length} រូបភាព)`,
        fileName: `${bundleBase}_images.zip`,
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

      onNotify(
        `បានបំប្លែង និងរក្សាទុក ${nextPages.length} ទំព័រលើវេបសាយរួចរាល់!`,
        'success'
      );
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការបំប្លែង PDF ទៅជារូបភាព!', 'error');
    } finally {
      setIsRendering(false);
    }
  };

  const loadAndRenderFiles = async (fileList: FileList, append = false) => {
    const validFiles = Array.from(fileList).filter(isPdfFile);

    if (validFiles.length === 0) {
      onNotify('សូមជ្រើសរើសឯកសារប្រភេទ PDF ប៉ុណ្ណោះ!', 'error');
      return;
    }

    setIsLoadingFiles(true);
    try {
      const pdfjsLib = await getPdfJs();
      let failedCount = 0;

      const results = await mapWithConcurrency(validFiles, 4, async (file) => {
        try {
          const arrayBuffer = await file.arrayBuffer();
          const loadedDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
          return {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
            file,
            doc: loadedDoc,
            name: file.name,
            size: file.size,
            pageCount: loadedDoc.numPages,
          } as LoadedPdfEntry;
        } catch (error) {
          console.error(`Failed loading PDF ${file.name}:`, error);
          failedCount++;
          return null;
        }
      });

      const newEntries = results.filter((item): item is LoadedPdfEntry => item !== null);

      if (failedCount > 0) {
        onNotify(
          `មានឯកសារ ${failedCount} មិនអាចអានបាន (អាចជាប់លេខសម្ងាត់ ឬខូច)!`,
          'error'
        );
      }

      if (newEntries.length === 0) return;

      const nextEntries = append ? [...loadedPdfs, ...newEntries] : newEntries;
      setLoadedPdfs(nextEntries);
      setIsLoadingFiles(false);
      await renderAllPdfs(nextEntries, imgFormat, imgScale, tonePreset);
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleRerender = () => {
    if (loadedPdfs.length === 0 || isRendering) return;
    void renderAllPdfs(loadedPdfs, imgFormat, imgScale, tonePreset);
  };

  const syncUpdatedPagesToSaved = async (updatedPages: RenderedPageItem[]) => {
    if (!savedRecordId || updatedPages.length === 0) return;
    const bundleBase = getBundleBaseName(loadedPdfs);
    const JSZip = await getJsZip();
    const zip = new JSZip();
    updatedPages.forEach((p) => zip.file(p.fileName, p.blob));
    const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    await onSaveRecord({
      id: savedRecordId,
      source: 'pdf2img',
      title: `${bundleBase} (${updatedPages.length} រូបភាព)`,
      fileName: `${bundleBase}_images.zip`,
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

  const handleRotateRenderedPage = async (index: number) => {
    const target = renderedPages[index];
    if (!target) return;
    try {
      const targetMime =
        target.blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
      const rotatedBlob = await rotateImageBlob90(target.blob, targetMime);
      const updated = renderedPages.map((item, idx) => {
        if (idx !== index) return item;
        URL.revokeObjectURL(item.url);
        return {
          ...item,
          blob: rotatedBlob,
          url: URL.createObjectURL(rotatedBlob),
          size: rotatedBlob.size,
        };
      });
      setRenderedPages(updated);
      void syncUpdatedPagesToSaved(updated);
      onNotify(`បានបង្វិលទំព័រទី ${index + 1} (90°) រួចរាល់!`, 'success');
    } catch (error) {
      console.error(error);
      onNotify('មិនអាចបង្វិលទំព័រនេះបានទេ!', 'error');
    }
  };

  const handleInsertBlankAfterRendered = async (afterIndex: number) => {
    try {
      const blankFile = await createBlankPageFile();
      const blankEntry: RenderedPageItem = {
        pageNum: afterIndex + 2,
        blob: blankFile,
        url: URL.createObjectURL(blankFile),
        fileName: blankFile.name,
        size: blankFile.size,
      };
      const updated = [
        ...renderedPages.slice(0, afterIndex + 1),
        blankEntry,
        ...renderedPages.slice(afterIndex + 1),
      ].map((item, idx) => ({ ...item, pageNum: idx + 1 }));
      setRenderedPages(updated);
      void syncUpdatedPagesToSaved(updated);
      onNotify(`បានបន្ថែមទំព័រទទេថ្មី (ទំព័រទី ${afterIndex + 2}) រួចរាល់!`, 'success');
    } catch (error) {
      console.error(error);
      onNotify('មិនអាចបន្ថែមទំព័រទទេបានទេ!', 'error');
    }
  };

  const handleDeleteRenderedPage = (index: number) => {
    if (renderedPages.length <= 1) {
      onNotify('មិនអាចលុបទំព័រតែមួយគត់ចុងក្រោយបានទេ!', 'warning');
      return;
    }
    const removed = renderedPages[index];
    if (removed) URL.revokeObjectURL(removed.url);
    const updated = renderedPages
      .filter((_, idx) => idx !== index)
      .map((item, idx) => ({ ...item, pageNum: idx + 1 }));
    setRenderedPages(updated);
    void syncUpdatedPagesToSaved(updated);
    onNotify(`បានលុបទំព័រទី ${index + 1} ចេញរួចរាល់!`, 'info');
  };

  const handleShareFiles = async (files: File[], title: string) => {
    const res = await shareFilesNative({ files, title, text: title }, onNotify);
    if (res === 'unsupported') {
      setSharePayload({ files, title });
    }
  };

  const buildZipBlob = async () => {
    const JSZip = await getJsZip();
    const zip = new JSZip();
    renderedPages.forEach((item) => {
      zip.file(item.fileName, item.blob);
    });
    return zip.generateAsync({ type: 'blob', compression: 'STORE' });
  };

  const handleDownloadAllZip = async () => {
    if (renderedPages.length === 0) return;
    onNotify('កំពុងខ្ចប់រូបភាពជាឯកសារ ZIP...', 'info');
    try {
      const content = await buildZipBlob();
      const baseName = getBundleBaseName(loadedPdfs);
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
      const baseName = getBundleBaseName(loadedPdfs);
      const zipFile = buildFileFromData(content, `${baseName}_images.zip`, 'application/zip');
      await handleShareFiles([zipFile], zipFile.name);
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការបង្កើត ZIP!', 'error');
    }
  };

  const progressPercent =
    progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  const galleryItems: PreviewGalleryItem[] = renderedPages.map((p, idx) => ({
    id: `page-${idx}-${p.fileName}`,
    url: p.url,
    name: p.fileName,
    size: p.size,
    label: `ទំព័រទី ${idx + 1} — ${p.fileName}`,
  }));

  const organizingEntry = loadedPdfs.find((e) => e.id === organizingPdfId) || null;

  return (
    <section
      aria-labelledby="pdf2img-heading"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-8 transition-colors"
    >
      <div className="max-w-2xl mx-auto text-center mb-6">
        <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 mb-2.5 md:hidden">
          <FileImage className="w-5 h-5" />
        </div>
        <h2
          id="pdf2img-heading"
          className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white mb-1.5"
        >
          ប្តូរពីឯកសារ PDF ទៅជារូបភាព
        </h2>
        <p className="text-slate-600 dark:text-slate-400 text-xs sm:text-sm leading-relaxed">
          ជ្រើសរើស PDF មួយ ឬច្រើនក្នុងពេលតែមួយ បង្វិល លុប ឬបន្ថែមទំព័រទទេក្នុងទំព័រនីមួយៗ រួចទាញយក ឬចែករំលែក។
        </p>
      </div>

      <DropZone
        multiple
        onFilesSelected={(files) => void loadAndRenderFiles(files, false)}
        title="ចុចទីនេះ ឬទាញឯកសារ PDF មកទម្លាក់"
        subtitle="ជ្រើស .PDF ច្រើនក្នុងពេលតែមួយ (លើទូរស័ព្ទ៖ ចុចសង្កត់លើឯកសារ ១ ដើម្បីធីកជ្រើសច្រើន)"
        accentColor="indigo"
        icon={<FileText className="w-6 h-6 sm:w-7 sm:h-7" />}
      />

      {onOpenNewWorkModal && loadedPdfs.length === 0 && (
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

      {isLoadingFiles && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-center justify-center gap-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/40 px-4 py-3 text-xs sm:text-sm font-semibold text-indigo-800 dark:text-indigo-200"
        >
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>សូមរង់ចាំបន្តិច... កំពុងផ្ទុកឯកសារ PDF</span>
        </div>
      )}

      {loadedPdfs.length > 0 && (
        <div className="mt-7 pt-7 border-t border-slate-200 dark:border-slate-800 space-y-5">
          {/* Loaded PDFs List + Format Settings */}
          <div className="flex flex-col gap-4 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-slate-900 dark:text-white text-sm truncate">
                    {loadedPdfs.length === 1
                      ? loadedPdfs[0].name
                      : `បានជ្រើសឯកសារ PDF ចំនួន ${loadedPdfs.length}`}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    សរុប {totalSourcePages} ទំព័រ · {formatBytes(totalSourceSize)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={addMorePdfRef}
                  type="file"
                  multiple
                  onChange={(e) => {
                    if (e.target.files?.length) void loadAndRenderFiles(e.target.files, true);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isRendering}
                  onClick={() => addMorePdfRef.current?.click()}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>បន្ថែម PDF</span>
                </button>
                {loadedPdfs.length === 1 && (
                  <button
                    type="button"
                    disabled={isRendering}
                    onClick={() => setOrganizingPdfId(loadedPdfs[0].id)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/70 text-teal-700 dark:text-teal-300 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <LayoutGrid className="w-4 h-4" />
                    <span>កែទំព័រ PDF (លុប/បង្វិល/ទទេ)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    resetWorkspace();
                    onNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>ការងារថ្មី</span>
                </button>
              </div>
            </div>

            {/* Individual PDF Chips/Rows when multiple PDFs loaded */}
            {loadedPdfs.length > 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                {loadedPdfs.map((entry, idx) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        #{idx + 1} · {entry.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {entry.pageCount} ទំព័រ · {formatBytes(entry.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOrganizingPdfId(entry.id)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/70 text-teal-700 dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>កែទំព័រ</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2.5 pt-1">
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
                className="col-span-2 sm:col-span-1 min-h-[40px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${isRendering ? 'animate-spin' : ''}`} />
                <span>បំប្លែងឡើងវិញ</span>
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          {isRendering && (
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums">
                <span>សូមរង់ចាំបន្តិច... កំពុងដំណើរការបំប្លែងទំព័រ</span>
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
              <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-200 tabular-nums">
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
                  key={`${index}-${page.fileName}`}
                  className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col"
                >
                  <div className="flex items-center justify-between px-2.5 py-1.5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                      ទំព័រទី {index + 1}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                        {formatBytes(page.size)}
                      </span>
                      <button
                        type="button"
                        disabled={renderedPages.length <= 1}
                        onClick={() => handleDeleteRenderedPage(index)}
                        title={
                          renderedPages.length <= 1
                            ? 'មិនអាចលុបទំព័រតែមួយគត់បានទេ'
                            : `លុបទំព័រទី ${index + 1}`
                        }
                        aria-label={`លុបទំព័រទី ${index + 1}`}
                        className="w-6 h-6 rounded-md text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-30 flex items-center justify-center transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewIndex(index)}
                    className="group aspect-[3/4] bg-slate-100 dark:bg-slate-950/70 relative overflow-hidden flex items-center justify-center p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-600"
                  >
                    <img
                      src={page.url}
                      alt={`ទំព័រទី ${index + 1}`}
                      decoding="async"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain rounded shadow-xs"
                    />
                    <span className="absolute bottom-2 right-2 w-7 h-7 rounded-lg bg-slate-900/75 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <ZoomIn className="w-3.5 h-3.5" />
                    </span>
                  </button>

                  {/* Page manipulation + export controls */}
                  <div className="p-2 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => void handleRotateRenderedPage(index)}
                        title="បង្វិល 90°"
                        className="min-h-[34px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors"
                      >
                        <RotateCw className="w-3 h-3 shrink-0" />
                        <span>បង្វិល 90°</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleInsertBlankAfterRendered(index)}
                        title="បន្ថែមទំព័រទទេនៅបន្ទាប់"
                        className="min-h-[34px] rounded-lg bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/70 text-teal-700 dark:text-teal-300 text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors"
                      >
                        <FilePlus2 className="w-3 h-3 shrink-0" />
                        <span>+ទំព័រទទេ</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditorInitialTool('transform');
                          setEditingIndex(index);
                        }}
                        title="កែសម្រួល · ស្កែន · ហាយឡាយ"
                        aria-label={`កែសម្រួលទំព័រទី ${index + 1}`}
                        className="min-h-[34px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">កែ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleShareFiles(
                            [buildFileFromData(page.blob, page.fileName, page.blob.type || imgFormat)],
                            page.fileName
                          )
                        }
                        title="ចែករំលែក"
                        aria-label={`ចែករំលែកទំព័រទី ${index + 1}`}
                        className="min-h-[34px] rounded-lg bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/70 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">ផ្ញើ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerFileDownload(
                            page.blob,
                            page.fileName,
                            page.blob.type || imgFormat
                          )
                        }
                        title="ទាញយក"
                        aria-label={`ទាញយកទំព័រទី ${index + 1}`}
                        className="min-h-[34px] rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-600 dark:hover:bg-blue-600 text-blue-700 dark:text-blue-300 hover:text-white dark:hover:text-white text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">យក</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <Suspense fallback={<LoadingFallbackModal />}>
      {organizingEntry && (
        <PdfPreviewModal
          pdfSource={organizingEntry.file}
          fileName={organizingEntry.name}
          fileSize={organizingEntry.size}
          initialView="grid"
          onShare={() =>
            handleShareFiles([organizingEntry.file], organizingEntry.name)
          }
          onDownload={() =>
            triggerFileDownload(
              organizingEntry.file,
              organizingEntry.name,
              'application/pdf'
            )
          }
          onUpdatePdf={async (nextBytes, nextPageCount) => {
            const updatedFile = buildFileFromData(
              nextBytes,
              organizingEntry.name,
              'application/pdf'
            );
            const [pdfjsLib, buffer] = await Promise.all([
              getPdfJs(),
              Promise.resolve(nextBytes.slice().buffer),
            ]);
            const reloadedDoc = await pdfjsLib.getDocument({ data: buffer }).promise;
            const updatedEntries = loadedPdfs.map((entry) =>
              entry.id === organizingEntry.id
                ? {
                    ...entry,
                    file: updatedFile,
                    doc: reloadedDoc,
                    size: updatedFile.size,
                    pageCount: nextPageCount,
                  }
                : entry
            );
            setLoadedPdfs(updatedEntries);
            await renderAllPdfs(updatedEntries, imgFormat, imgScale, tonePreset);
          }}
          onNotify={onNotify}
          onClose={() => setOrganizingPdfId(null)}
        />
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
                [buildFileFromData(target.blob, target.fileName, target.blob.type || imgFormat)],
                target.fileName
              );
            }
          }}
          onDownload={(idx) => {
            const target = renderedPages[idx];
            if (target)
              triggerFileDownload(
                target.blob,
                target.fileName,
                target.blob.type || imgFormat
              );
          }}
        />
      )}

      {editingIndex !== null && renderedPages[editingIndex] && (
        <ImageEditorModal
          imageUrl={renderedPages[editingIndex].url}
          fileName={renderedPages[editingIndex].fileName}
          mimeType={renderedPages[editingIndex].blob.type || imgFormat}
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
      </Suspense>
    </section>
  );
}
