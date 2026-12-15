import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileOutput,
  FilePlus2,
  FileSpreadsheet,
  Images,
  Loader2,
  Plus,
  ScanLine,
  Share2,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  ColorTonePreset,
  GeneratedPdfResult,
  PageSizeOption,
  SavedFileRecord,
  SelectedImageItem,
  ToastType,
} from '../types';
import {
  createBlankPageFile,
  encodeImageForPdf,
  formatBytes,
  getPdfLib,
  isSupportedImageFile,
  mapWithConcurrency,
  triggerFileDownload,
} from '../utils/pdfUtils';
import { COLOR_TONE_OPTIONS } from '../utils/scanUtils';
import { buildFileFromData, shareFilesNative } from '../utils/shareUtils';
import { DropZone } from './DropZone';
import type { PreviewGalleryItem } from './FullscreenPreviewModal';
import type { EditedImageOutput } from './ImageEditorModal';
import { LoadingFallbackModal } from './LoadingFallbackModal';

const DocumentScanModal = lazy(() =>
  import('./DocumentScanModal').then((m) => ({ default: m.DocumentScanModal }))
);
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

interface ImageToPdfTabProps {
  workSignal?: { nonce: number; mode: 'reset' | 'scan' | 'blank' };
  onOpenNewWorkModal?: () => void;
  onNotify: (message: string, type?: ToastType) => void;
  onSaveRecord: (record: SavedFileRecord) => Promise<void>;
  onDeleteSavedRecord: (id: string) => Promise<void>;
}

export function ImageToPdfTab({
  workSignal,
  onOpenNewWorkModal,
  onNotify,
  onSaveRecord,
  onDeleteSavedRecord,
}: ImageToPdfTabProps) {
  const [images, setImages] = useState<SelectedImageItem[]>([]);
  const [pageSize, setPageSize] = useState<PageSizeOption>('fit');
  const [margin, setMargin] = useState<number>(0);
  const [tonePreset, setTonePreset] = useState<ColorTonePreset>('normal');
  const [outputName, setOutputName] = useState<string>('converted_images');
  const [isConverting, setIsConverting] = useState(false);
  const [generatedPdf, setGeneratedPdf] = useState<GeneratedPdfResult | null>(null);

  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editorInitialTool, setEditorInitialTool] = useState<
    'transform' | 'crop' | 'highlight' | 'adjust'
  >('transform');
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showPdfPreview, setShowPdfPreview] = useState(false);
  const [sharePayload, setSharePayload] = useState<{ files: File[]; title: string } | null>(null);

  const addMoreInputRef = useRef<HTMLInputElement | null>(null);
  const imagesRef = useRef<SelectedImageItem[]>([]);
  imagesRef.current = images;

  useEffect(() => {
    return () => {
      imagesRef.current.forEach((img) => URL.revokeObjectURL(img.url));
    };
  }, []);

  const resetWorkspace = useCallback(() => {
    imagesRef.current.forEach((img) => URL.revokeObjectURL(img.url));
    setImages([]);
    setGeneratedPdf(null);
    setPreviewIndex(null);
    setEditingIndex(null);
    setShowPdfPreview(false);
    setPageSize('fit');
    setMargin(0);
    setTonePreset('normal');
    setOutputName('converted_images');
  }, []);

  const handleAddBlankPage = useCallback(
    async (openEditor = false, replaceCurrent = false) => {
      try {
        const blankFile = await createBlankPageFile();
        const item: SelectedImageItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          file: blankFile,
          url: URL.createObjectURL(blankFile),
          name: blankFile.name,
          size: blankFile.size,
        };
        const nextIndex = replaceCurrent ? 0 : imagesRef.current.length;
        if (replaceCurrent) {
          imagesRef.current.forEach((img) => URL.revokeObjectURL(img.url));
          setImages([item]);
        } else {
          setImages((prev) => [...prev, item]);
        }
        setGeneratedPdf(null);
        if (openEditor) {
          setEditorInitialTool('highlight');
          setEditingIndex(nextIndex);
        }
        onNotify('បានបង្កើតទំព័រទទេ A4 ថ្មីរួចរាល់!', 'success');
      } catch (error) {
        console.error(error);
        onNotify('មិនអាចបង្កើតទំព័រទទេថ្មីបានទេ!', 'error');
      }
    },
    [onNotify]
  );

  useEffect(() => {
    if (!workSignal || workSignal.nonce === 0) return;
    resetWorkspace();
    if (workSignal.mode === 'scan') {
      setShowScannerModal(true);
    } else if (workSignal.mode === 'blank') {
      void handleAddBlankPage(true, true);
    }
  }, [workSignal, resetWorkspace, handleAddBlankPage]);

  const handleFilesAdded = (fileList: FileList) => {
    const nextItems: SelectedImageItem[] = [];
    Array.from(fileList).forEach((file) => {
      if (isSupportedImageFile(file)) {
        nextItems.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          file,
          url: URL.createObjectURL(file),
          name: file.name,
          size: file.size,
        });
      }
    });

    if (nextItems.length > 0) {
      setImages((prev) => [...prev, ...nextItems]);
      setGeneratedPdf(null);
      onNotify(`បានបញ្ចូលរូបភាពចំនួន ${nextItems.length} សន្លឹក`, 'success');
    } else {
      onNotify('សូមជ្រើសរើសឯកសាររូបភាព JPG, PNG ឬ WebP ប៉ុណ្ណោះ!', 'error');
    }
  };

  const handleScannedFileAdded = (file: File) => {
    const item: SelectedImageItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      file,
      url: URL.createObjectURL(file),
      name: file.name,
      size: file.size,
    };
    setImages((prev) => [...prev, item]);
    setGeneratedPdf(null);
  };

  const moveImage = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= images.length) return;
    setImages((prev) => {
      const updated = [...prev];
      const temp = updated[index];
      updated[index] = updated[targetIndex];
      updated[targetIndex] = temp;
      return updated;
    });
    setGeneratedPdf(null);
  };

  const removeImage = (index: number) => {
    setImages((prev) => {
      const removed = prev[index];
      if (removed) URL.revokeObjectURL(removed.url);
      return prev.filter((_, i) => i !== index);
    });
    setGeneratedPdf(null);
  };

  const replaceImageAt = (index: number, newFile: File) => {
    if (!isSupportedImageFile(newFile)) {
      onNotify('សូមជ្រើសរើសឯកសាររូបភាព JPG, PNG ឬ WebP ប៉ុណ្ណោះ!', 'error');
      return;
    }
    setImages((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        URL.revokeObjectURL(item.url);
        return {
          ...item,
          file: newFile,
          url: URL.createObjectURL(newFile),
          name: newFile.name,
          size: newFile.size,
        };
      })
    );
    setGeneratedPdf(null);
    onNotify('បានផ្លាស់ប្តូររូបភាពថ្មីរួចរាល់!', 'success');
  };

  const handleSaveEditedImage = (index: number, output: EditedImageOutput) => {
    setImages((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        URL.revokeObjectURL(item.url);
        return {
          ...item,
          file: output.file,
          url: output.url,
          name: output.fileName,
          size: output.size,
        };
      })
    );
    setGeneratedPdf(null);
    setEditingIndex(null);
  };

  const clearAll = () => {
    images.forEach((img) => URL.revokeObjectURL(img.url));
    setImages([]);
    setGeneratedPdf(null);
  };

  const handleShareFiles = async (files: File[], title: string) => {
    const result = await shareFilesNative({ files, title, text: title }, onNotify);
    if (result === 'unsupported') {
      setSharePayload({ files, title });
    }
  };

  const handleConvert = async () => {
    if (images.length === 0 || isConverting) return;
    setIsConverting(true);

    try {
      const [{ PDFDocument }, encodedImages] = await Promise.all([
        getPdfLib(),
        mapWithConcurrency(images, 3, (item) => encodeImageForPdf(item.file, tonePreset)),
      ]);
      const pdfDoc = await PDFDocument.create();

      for (const { bytes, type } of encodedImages) {
        const embeddedImage =
          type === 'image/png' ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);

        const imgDims = embeddedImage.scale(1);
        let pageWidth: number;
        let pageHeight: number;

        if (pageSize === 'a4') {
          pageWidth = 595.28;
          pageHeight = 841.89;
        } else if (pageSize === 'a4-landscape') {
          pageWidth = 841.89;
          pageHeight = 595.28;
        } else if (pageSize === 'letter') {
          pageWidth = 612;
          pageHeight = 792;
        } else {
          pageWidth = imgDims.width + margin * 2;
          pageHeight = imgDims.height + margin * 2;
        }

        const page = pdfDoc.addPage([pageWidth, pageHeight]);
        const availWidth = Math.max(1, pageWidth - margin * 2);
        const availHeight = Math.max(1, pageHeight - margin * 2);
        const scale = Math.min(availWidth / imgDims.width, availHeight / imgDims.height);

        const drawWidth = imgDims.width * scale;
        const drawHeight = imgDims.height * scale;
        const x = (pageWidth - drawWidth) / 2;
        const y = (pageHeight - drawHeight) / 2;

        page.drawImage(embeddedImage, {
          x,
          y,
          width: drawWidth,
          height: drawHeight,
        });
      }

      const pdfBytes = await pdfDoc.save();
      const safeName = (outputName.trim() || 'converted_images').replace(/\.pdf$/i, '');
      const fullName = `${safeName}.pdf`;
      const savedId = `img2pdf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const pdfBlob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });

      await onSaveRecord({
        id: savedId,
        source: 'img2pdf',
        title: fullName,
        fileName: fullName,
        mimeType: 'application/pdf',
        size: pdfBytes.byteLength,
        pageCount: images.length,
        createdAt: Date.now(),
        blob: pdfBlob,
      });

      setGeneratedPdf({
        savedId,
        bytes: pdfBytes,
        fileName: fullName,
        size: pdfBytes.byteLength,
        pageCount: images.length,
      });

      onNotify('បានបង្កើត និងរក្សាទុក PDF លើវេបសាយរួចរាល់ (មិនទាន់ទាញយកទេ)!', 'success');
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការបង្កើត PDF សូមព្យាយាមម្តងទៀត!', 'error');
    } finally {
      setIsConverting(false);
    }
  };

  const galleryItems: PreviewGalleryItem[] = images.map((img, i) => ({
    id: img.id,
    url: img.url,
    name: img.name,
    size: img.size,
    label: `រូបភាព #${i + 1} — ${img.name}`,
  }));

  return (
    <section
      aria-labelledby="img2pdf-heading"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-8 transition-colors"
    >
      <div className="max-w-2xl mx-auto text-center mb-6">
        <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 mb-2.5 sm:hidden">
          <Images className="w-5 h-5" />
        </div>
        <h2
          id="img2pdf-heading"
          className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white mb-1.5"
        >
          ប្តូរពីរូបភាព ទៅជាឯកសារ PDF
        </h2>
        <p className="text-slate-600 dark:text-slate-400 text-xs sm:text-sm leading-relaxed">
          ជ្រើសរើសរូបភាព (JPG, PNG, WebP) ម្តងច្រើនសន្លឹក ពិនិត្យពេញ កែសម្រួល និងរួមបញ្ចូលគ្នាជាឯកសារ PDF តែមួយ។
        </p>
      </div>

      <DropZone
        accept="image/*"
        multiple
        onFilesSelected={handleFilesAdded}
        title="ចុចទីនេះ ឬទាញរូបភាពមកទម្លាក់"
        subtitle="គាំទ្រការជ្រើសរើសរូបភាព JPG, PNG, WebP ច្រើនក្នុងពេលតែមួយ"
        accentColor="blue"
        icon={<UploadCloud className="w-6 h-6 sm:w-7 sm:h-7" />}
      />

      {/* Quick Action Bar */}
      <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={() => setShowScannerModal(true)}
          className="min-h-[42px] px-4 py-2 rounded-xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/70 dark:bg-blue-950/40 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
        >
          <ScanLine className="w-4 h-4 shrink-0" />
          <span>ស្កែនឯកសារ (កាមេរ៉ា / Scan)</span>
        </button>
        <button
          type="button"
          onClick={() => void handleAddBlankPage(true, false)}
          className="min-h-[42px] px-4 py-2 rounded-xl border border-teal-200 dark:border-teal-800/80 bg-teal-50/70 dark:bg-teal-950/40 hover:bg-teal-100/80 dark:hover:bg-teal-900/50 text-teal-700 dark:text-teal-300 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
        >
          <FileSpreadsheet className="w-4 h-4 shrink-0" />
          <span>បង្កើតក្រដាសទទេ (A4)</span>
        </button>
        {onOpenNewWorkModal && (
          <button
            type="button"
            onClick={onOpenNewWorkModal}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4 shrink-0" />
            <span>បង្កើត ការងារថ្មី</span>
          </button>
        )}
      </div>

      {images.length > 0 && (
        <div className="mt-7 pt-7 border-t border-slate-200 dark:border-slate-800 space-y-5">
          {/* Controls Toolbar */}
          <div className="flex flex-col gap-4 bg-slate-50 dark:bg-slate-800/60 p-3.5 sm:p-4 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label
                  htmlFor="pdf-page-size"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  ទំហំទំព័រ
                </label>
                <select
                  id="pdf-page-size"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(e.target.value as PageSizeOption);
                    setGeneratedPdf(null);
                  }}
                  className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="fit">Auto Fit (តាមទំហំរូប)</option>
                  <option value="a4">ក្រដាស A4 បញ្ឈរ</option>
                  <option value="a4-landscape">ក្រដាស A4 ផ្តេក</option>
                  <option value="letter">ក្រដាស Letter</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pdf-margin"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  គែមសងខាង
                </label>
                <select
                  id="pdf-margin"
                  value={margin}
                  onChange={(e) => {
                    setMargin(Number(e.target.value));
                    setGeneratedPdf(null);
                  }}
                  className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value={0}>គ្មានគែម (0px)</option>
                  <option value={20}>គែមតូច (20px)</option>
                  <option value={40}>គែមមធ្យម (40px)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pdf-tone-preset"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  ជម្រើសពណ៌ច្បាស់ (Scan)
                </label>
                <select
                  id="pdf-tone-preset"
                  value={tonePreset}
                  onChange={(e) => {
                    setTonePreset(e.target.value as ColorTonePreset);
                    setGeneratedPdf(null);
                  }}
                  className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {COLOR_TONE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="pdf-output-name"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  ឈ្មោះឯកសារ PDF
                </label>
                <input
                  id="pdf-output-name"
                  type="text"
                  value={outputName}
                  onChange={(e) => {
                    setOutputName(e.target.value);
                    setGeneratedPdf(null);
                  }}
                  placeholder="converted_images"
                  className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
              <input
                ref={addMoreInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  if (e.target.files?.length) handleFilesAdded(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => setShowScannerModal(true)}
                className="min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ScanLine className="w-4 h-4" />
                <span>ស្កែនបន្ថែម</span>
              </button>
              <button
                type="button"
                onClick={() => addMoreInputRef.current?.click()}
                className="min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>បន្ថែមរូប</span>
              </button>
              <button
                type="button"
                onClick={clearAll}
                className="min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                <span>សម្អាតទាំងអស់</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  resetWorkspace();
                  onNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
                }}
                className="min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>ការងារថ្មី</span>
              </button>
            </div>
          </div>

          {/* Unboxed Summary Metadata */}
          <div className="flex items-center justify-between text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            <span className="tabular-nums font-medium">
              ចំនួនរូបភាពសរុប៖ {images.length} សន្លឹក
            </span>
            <span className="tabular-nums text-slate-500 dark:text-slate-400">
              ទំហំសរុប · {formatBytes(images.reduce((acc, item) => acc + item.size, 0))}
            </span>
          </div>

          {/* Image Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
            {images.map((img, index) => (
              <div
                key={img.id}
                className="group bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col"
              >
                <div className="flex items-center justify-between px-2.5 py-1.5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                    #{index + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeImage(index)}
                    title="លុបចេញ"
                    aria-label={`លុបរូបភាពទី ${index + 1}`}
                    className="w-7 h-7 rounded-lg text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setPreviewIndex(index)}
                  className="aspect-[3/4] w-full bg-slate-100 dark:bg-slate-950/70 relative overflow-hidden flex items-center justify-center p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
                >
                  <img
                    src={img.url}
                    alt={img.name}
                    decoding="async"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                  <span className="absolute bottom-2 right-2 w-7 h-7 rounded-lg bg-slate-900/75 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <ZoomIn className="w-3.5 h-3.5" />
                  </span>
                </button>

                <div className="px-2.5 pt-2 pb-1.5 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {img.name}
                  </p>
                  <p className="text-slate-400 dark:text-slate-500 tabular-nums">
                    {formatBytes(img.size)}
                  </p>
                </div>

                <div className="px-1.5 pb-2 bg-white dark:bg-slate-900 grid grid-cols-4 gap-1">
                  <button
                    type="button"
                    onClick={() => moveImage(index, -1)}
                    disabled={index === 0}
                    title="រំកិលទៅមុខ"
                    aria-label={`រំកិលរូបភាពទី ${index + 1} ទៅមុខ`}
                    className="min-h-[34px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveImage(index, 1)}
                    disabled={index === images.length - 1}
                    title="រំកិលទៅក្រោយ"
                    aria-label={`រំកិលរូបភាពទី ${index + 1} ទៅក្រោយ`}
                    className="min-h-[34px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditorInitialTool('transform');
                      setEditingIndex(index);
                    }}
                    title="កែសម្រួល · ស្កែន · ហាយឡាយ"
                    aria-label={`កែសម្រួលរូបភាពទី ${index + 1}`}
                    className="min-h-[34px] rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/70 text-blue-700 dark:text-blue-300 flex items-center justify-center transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShareFiles([img.file], img.name)}
                    title="ចែករំលែក ឬ ទាញយក"
                    aria-label={`ចែករំលែករូបភាពទី ${index + 1}`}
                    className="min-h-[34px] rounded-lg bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/70 text-sky-700 dark:text-sky-300 flex items-center justify-center transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Generated PDF Ready Bar */}
          {generatedPdf && (
            <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-emerald-950 dark:text-emerald-100 truncate">
                    {generatedPdf.fileName}
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {generatedPdf.pageCount} ទំព័រ · {formatBytes(generatedPdf.size)} · រក្សាទុកលើវេបសាយរួចរាល់ (ទុកសិន)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPdfPreview(true)}
                  className="min-h-[40px] px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Eye className="w-4 h-4" />
                  <span>ពិនិត្យ PDF ពេញ</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleShareFiles(
                      [
                        buildFileFromData(
                          generatedPdf.bytes,
                          generatedPdf.fileName,
                          'application/pdf'
                        ),
                      ],
                      generatedPdf.fileName
                    )
                  }
                  className="min-h-[40px] px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4" />
                  <span>ចែករំលែក</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerFileDownload(
                      generatedPdf.bytes,
                      generatedPdf.fileName,
                      'application/pdf'
                    )
                  }
                  className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>ទាញយក</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (generatedPdf.savedId) {
                      await onDeleteSavedRecord(generatedPdf.savedId);
                    }
                    setGeneratedPdf(null);
                  }}
                  className="min-h-[40px] px-3.5 py-2 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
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
                  className="col-span-2 sm:col-span-1 min-h-[40px] px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>បង្កើត ការងារថ្មី</span>
                </button>
              </div>
            </div>
          )}

          {/* Convert CTA */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
            <button
              type="button"
              onClick={handleConvert}
              disabled={isConverting}
              className="w-full sm:w-auto min-h-[48px] px-6 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 active:scale-[0.99] text-white text-sm sm:text-base font-semibold rounded-xl transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              {isConverting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>សូមរង់ចាំបន្តិច... កំពុងបង្កើត PDF</span>
                </>
              ) : (
                <>
                  <FileOutput className="w-4 h-4" />
                  <span>បង្កើតឯកសារ PDF</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <Suspense fallback={<LoadingFallbackModal />}>
        {previewIndex !== null && images[previewIndex] && (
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
          onReplace={replaceImageAt}
          onShare={(idx) => {
            const target = images[idx];
            if (target) handleShareFiles([target.file], target.name);
          }}
          onDownload={(idx) => {
            const target = images[idx];
            if (target) triggerFileDownload(target.file, target.name, target.file.type);
          }}
        />
      )}

      {editingIndex !== null && images[editingIndex] && (
        <ImageEditorModal
          imageUrl={images[editingIndex].url}
          fileName={images[editingIndex].name}
          mimeType={images[editingIndex].file.type}
          initialTool={editorInitialTool}
          onSave={(out) => handleSaveEditedImage(editingIndex, out)}
          onReplace={(newFile) => replaceImageAt(editingIndex, newFile)}
          onClose={() => setEditingIndex(null)}
          onNotify={onNotify}
        />
      )}

      {showScannerModal && (
        <DocumentScanModal
          onAddScannedFile={handleScannedFileAdded}
          onClose={() => setShowScannerModal(false)}
          onNotify={onNotify}
        />
      )}

      {showPdfPreview && generatedPdf && (
        <PdfPreviewModal
          pdfSource={generatedPdf.bytes}
          fileName={generatedPdf.fileName}
          fileSize={generatedPdf.size}
          onShare={() =>
            handleShareFiles(
              [buildFileFromData(generatedPdf.bytes, generatedPdf.fileName, 'application/pdf')],
              generatedPdf.fileName
            )
          }
          onDownload={() =>
            triggerFileDownload(generatedPdf.bytes, generatedPdf.fileName, 'application/pdf')
          }
          onUpdatePdf={async (nextBytes, nextPageCount) => {
            const nextId =
              generatedPdf.savedId ||
              `img2pdf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const pdfBlob = new Blob([new Uint8Array(nextBytes)], { type: 'application/pdf' });
            await onSaveRecord({
              id: nextId,
              source: 'img2pdf',
              title: generatedPdf.fileName,
              fileName: generatedPdf.fileName,
              mimeType: 'application/pdf',
              size: nextBytes.byteLength,
              pageCount: nextPageCount,
              createdAt: Date.now(),
              blob: pdfBlob,
            });
            setGeneratedPdf({
              ...generatedPdf,
              savedId: nextId,
              bytes: nextBytes,
              size: nextBytes.byteLength,
              pageCount: nextPageCount,
            });
          }}
          onNotify={onNotify}
          onClose={() => setShowPdfPreview(false)}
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
