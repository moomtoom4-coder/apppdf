import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  FileArchive,
  FilePlus2,
  FileText,
  LayoutGrid,
  Loader2,
  Minimize2,
  Plus,
  RotateCw,
  Share2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  ColorTonePreset,
  CompressLevel,
  CompressionResult,
  SavedFileRecord,
  ToastType,
} from '../types';
import {
  formatBytes,
  getJsZip,
  getPdfJs,
  getPdfLib,
  getSafePdfRenderScale,
  isPdfFile,
  mapWithConcurrency,
  triggerFileDownload,
} from '../utils/pdfUtils';
import { applyToneAndAdjustments, COLOR_TONE_OPTIONS } from '../utils/scanUtils';
import { buildFileFromData, shareFilesNative } from '../utils/shareUtils';
import { DropZone } from './DropZone';
import { LoadingFallbackModal } from './LoadingFallbackModal';

const PdfPreviewModal = lazy(() =>
  import('./PdfPreviewModal').then((m) => ({ default: m.PdfPreviewModal }))
);
const ShareSheetModal = lazy(() =>
  import('./ShareSheetModal').then((m) => ({ default: m.ShareSheetModal }))
);

interface CompressPdfTabProps {
  resetNonce?: number;
  onOpenNewWorkModal?: () => void;
  onNotify: (message: string, type?: ToastType) => void;
  onSaveRecord: (record: SavedFileRecord) => Promise<void>;
  onDeleteSavedRecord: (id: string) => Promise<void>;
}

interface SelectedCompressItem {
  id: string;
  file: File;
  pageCount: number;
}

const COMPRESSION_OPTIONS: Array<{
  value: CompressLevel;
  title: string;
  tag: string;
  tagColor: string;
  description: string;
}> = [
  {
    value: 'low',
    title: 'បង្រួមតិច (ច្បាស់បំផុត)',
    tag: 'HD 100%',
    tagColor: 'text-blue-700 dark:text-blue-400',
    description: 'រក្សាគុណភាពច្បាស់ដូចដើម ស័ក្តិសមសម្រាប់ឯកសារបោះពុម្ព។',
  },
  {
    value: 'medium',
    title: 'បង្រួមល្មម (ច្បាស់ល្អ)',
    tag: 'ណែនាំ · តូច & ច្បាស់',
    tagColor: 'text-emerald-700 dark:text-emerald-400',
    description: 'កាត់បន្ថយទំហំបានច្រើន ប៉ុន្តែអក្សរ និងរូបភាពនៅតែច្បាស់ល្អ។',
  },
  {
    value: 'high',
    title: 'បង្រួមខ្លាំង (តូចបំផុត)',
    tag: 'ទំហំតូចបំផុត',
    tagColor: 'text-amber-700 dark:text-amber-400',
    description: 'បង្រួមទំហំឱ្យតូចបំផុត ស័ក្តិសមសម្រាប់ផ្ញើតាមអ៊ីនធឺណិតយឺត។',
  },
];

export function CompressPdfTab({
  resetNonce,
  onOpenNewWorkModal,
  onNotify,
  onSaveRecord,
  onDeleteSavedRecord,
}: CompressPdfTabProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedCompressItem[]>([]);
  const [level, setLevel] = useState<CompressLevel>('medium');
  const [pageRotation, setPageRotation] = useState<0 | 90 | 180 | 270>(0);
  const [toneFilter, setToneFilter] = useState<ColorTonePreset>('normal');
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [results, setResults] = useState<CompressionResult[]>([]);

  const [previewTarget, setPreviewTarget] = useState<
    | { kind: 'original'; itemId: string; initialView: 'single' | 'grid' }
    | { kind: 'compressed'; index: number }
    | null
  >(null);
  const [sharePayload, setSharePayload] = useState<{ files: File[]; title: string } | null>(null);

  const addFilesInputRef = useRef<HTMLInputElement | null>(null);

  const resetWorkspace = useCallback(() => {
    setSelectedFiles([]);
    setLevel('medium');
    setPageRotation(0);
    setToneFilter('normal');
    setStatusText('');
    setProgressPercent(0);
    setResults([]);
    setPreviewTarget(null);
  }, []);

  useEffect(() => {
    if (!resetNonce) return;
    resetWorkspace();
  }, [resetNonce, resetWorkspace]);

  const appendPdfFiles = async (fileList: FileList, replace = false) => {
    const validPdfs = Array.from(fileList).filter(isPdfFile);
    if (validPdfs.length === 0) {
      onNotify('សូមជ្រើសរើសឯកសារប្រភេទ PDF ប៉ុណ្ណោះ!', 'error');
      return;
    }

    setIsLoadingFiles(true);
    try {
      const pdfjsLib = await getPdfJs();
      let failedCount = 0;

      const loadedList = await mapWithConcurrency(validPdfs, 4, async (file) => {
        try {
          const arrayBuffer = await file.arrayBuffer();
          const loadedDoc = await pdfjsLib.getDocument({
            data: arrayBuffer,
            disableFontFace: true,
          }).promise;
          return {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
            file,
            pageCount: loadedDoc.numPages,
          } as SelectedCompressItem;
        } catch (error) {
          console.error(`Failed loading PDF ${file.name}:`, error);
          failedCount++;
          return null;
        }
      });

      const loaded = loadedList.filter((item): item is SelectedCompressItem => item !== null);

      if (failedCount > 0) {
        onNotify(`មានឯកសារ ${failedCount} មិនអាចអានបាន!`, 'error');
      }

      if (loaded.length > 0) {
        setSelectedFiles((prev) => (replace ? loaded : [...prev, ...loaded]));
        setResults([]);
        setProgressPercent(0);
        if (replace) {
          setPageRotation(0);
          setToneFilter('normal');
        }
        onNotify(`បានបញ្ចូលឯកសារ PDF ចំនួន ${loaded.length} ឯកសារ`, 'success');
      }
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const removeSourceItem = (id: string) => {
    setSelectedFiles((prev) => prev.filter((item) => item.id !== id));
    setResults([]);
  };

  const handleSharePdf = async (file: File) => {
    const status = await shareFilesNative(
      { files: [file], title: file.name, text: file.name },
      onNotify
    );
    if (status === 'unsupported') {
      setSharePayload({ files: [file], title: file.name });
    }
  };

  const handleCompress = async () => {
    if (selectedFiles.length === 0 || isCompressing) return;

    let renderScale = 2.0;
    let jpegQuality = 0.78;

    if (level === 'low') {
      renderScale = 3.0;
      jpegQuality = 0.94;
    } else if (level === 'high') {
      renderScale = 1.4;
      jpegQuality = 0.58;
    }

    setIsCompressing(true);
    setResults([]);
    setProgressPercent(0);
    setStatusText('កំពុងវិភាគ និងបង្រួមទំហំទំព័រ...');

    const totalPagesAll = Math.max(
      1,
      selectedFiles.reduce((acc, item) => acc + item.pageCount, 0)
    );
    let completedPagesAll = 0;
    const nextResults: CompressionResult[] = [];

    try {
      const [{ PDFDocument }, pdfjsLib] = await Promise.all([getPdfLib(), getPdfJs()]);
      for (let fIdx = 0; fIdx < selectedFiles.length; fIdx++) {
        const entry = selectedFiles[fIdx];
        const arrayBuffer = await entry.file.arrayBuffer();
        const srcPdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const totalPages = srcPdf.numPages;

        const newPdfDoc = await PDFDocument.create();

        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
          setStatusText(
            selectedFiles.length > 1
              ? `ឯកសារទី ${fIdx + 1}/${selectedFiles.length} · ទំព័រ ${pageNum}/${totalPages}...`
              : `កំពុងបង្ហាប់ទំព័រទី ${pageNum} នៃ ${totalPages}...`
          );

          const page = await srcPdf.getPage(pageNum);
          const baseRotation = (page.rotate + pageRotation) % 360;
          const originalViewport = page.getViewport({ scale: 1.0, rotation: baseRotation });
          const safeScale = getSafePdfRenderScale(
            originalViewport.width,
            originalViewport.height,
            renderScale
          );
          const renderViewport = page.getViewport({ scale: safeScale, rotation: baseRotation });

          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas 2D context unavailable');

          canvas.width = renderViewport.width;
          canvas.height = renderViewport.height;

          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';

          await page.render({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;

          if (toneFilter !== 'normal') {
            applyToneAndAdjustments(canvas, { preset: toneFilter });
          }

          const jpegBlob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error('Failed to encode compressed page'))),
              'image/jpeg',
              jpegQuality
            );
          });
          canvas.width = 0;
          canvas.height = 0;

          const jpegBytes = await jpegBlob.arrayBuffer();
          const embeddedImage = await newPdfDoc.embedJpg(jpegBytes);

          const newPage = newPdfDoc.addPage([originalViewport.width, originalViewport.height]);
          newPage.drawImage(embeddedImage, {
            x: 0,
            y: 0,
            width: originalViewport.width,
            height: originalViewport.height,
          });

          completedPagesAll++;
          setProgressPercent(Math.round((completedPagesAll / totalPagesAll) * 100));
        }

        let compressedBytes = await newPdfDoc.save({ useObjectStreams: true });
        const oldSize = entry.file.size;
        let newSize = compressedBytes.byteLength;

        if (newSize >= oldSize && pageRotation === 0 && toneFilter === 'normal') {
          const rawPdf = await PDFDocument.load(arrayBuffer);
          const optimizedBytes = await rawPdf.save({ useObjectStreams: true });
          if (optimizedBytes.byteLength < newSize) {
            compressedBytes = optimizedBytes;
            newSize = optimizedBytes.byteLength;
          }
        }

        const savedBytes = oldSize - newSize;
        const savedPercent = savedBytes > 0 ? Math.round((savedBytes / oldSize) * 100) : 0;
        const outName = entry.file.name.replace(/\.pdf$/i, '_compressed.pdf');
        const savedId = `compress-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const pdfBlob = new Blob([new Uint8Array(compressedBytes)], { type: 'application/pdf' });

        await onSaveRecord({
          id: savedId,
          source: 'compress',
          title: outName,
          fileName: outName,
          mimeType: 'application/pdf',
          size: newSize,
          pageCount: totalPages,
          createdAt: Date.now(),
          blob: pdfBlob,
        });

        nextResults.push({
          savedId,
          bytes: compressedBytes,
          oldSize,
          newSize,
          savedPercent,
          outName,
        });
      }

      setResults(nextResults);
      onNotify(
        nextResults.length > 1
          ? `បានបង្រួម និងរក្សាទុក PDF ចំនួន ${nextResults.length} ឯកសាររួចរាល់!`
          : 'បានបង្រួម និងរក្សាទុក PDF លើវេបសាយរួចរាល់ (មិនទាន់ទាញយកទេ)!',
        'success'
      );
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការបង្រួមទំហំ PDF!', 'error');
    } finally {
      setIsCompressing(false);
    }
  };

  const handleDownloadAllZip = async () => {
    if (results.length === 0) return;
    onNotify('កំពុងខ្ចប់ឯកសារ PDF ជា ZIP...', 'info');
    try {
      const JSZip = await getJsZip();
      const zip = new JSZip();
      results.forEach((res) => {
        zip.file(res.outName, res.bytes);
      });
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      triggerFileDownload(blob, 'compressed_pdfs.zip', 'application/zip');
      onNotify('ទាញយក ZIP បានជោគជ័យ!', 'success');
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការបង្កើត ZIP!', 'error');
    }
  };

  const totalSourcePages = selectedFiles.reduce((acc, item) => acc + item.pageCount, 0);
  const totalSourceSize = selectedFiles.reduce((acc, item) => acc + item.file.size, 0);

  const previewOriginalItem =
    previewTarget?.kind === 'original'
      ? selectedFiles.find((item) => item.id === previewTarget.itemId) || null
      : null;
  const previewCompressedItem =
    previewTarget?.kind === 'compressed' ? results[previewTarget.index] || null : null;

  return (
    <section
      aria-labelledby="compress-heading"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-8 transition-colors"
    >
      <div className="max-w-2xl mx-auto text-center mb-6">
        <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 mb-2.5 md:hidden">
          <Minimize2 className="w-5 h-5" />
        </div>
        <h2
          id="compress-heading"
          className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white mb-1.5"
        >
          បង្រួមទំហំ PDF ឲ្យតូច តែរក្សាគុណភាពច្បាស់
        </h2>
        <p className="text-slate-600 dark:text-slate-400 text-xs sm:text-sm leading-relaxed">
          ជ្រើសរើសឯកសារ PDF មួយ ឬច្រើនក្នុងពេលតែមួយ លុប បង្វិល ឬបន្ថែមទំព័រទទេ រួចបង្រួម និងចែករំលែកផ្ទាល់។
        </p>
      </div>

      <DropZone
        multiple
        onFilesSelected={(files) => void appendPdfFiles(files, selectedFiles.length === 0)}
        title="ចុចទីនេះ ឬទាញឯកសារ PDF មកទម្លាក់"
        subtitle="ជ្រើស .PDF ច្រើនក្នុងពេលតែមួយ (លើទូរស័ព្ទ៖ ចុចសង្កត់លើឯកសារ ១ ដើម្បីធីកជ្រើសច្រើន)"
        accentColor="emerald"
        icon={<FileArchive className="w-6 h-6 sm:w-7 sm:h-7" />}
      />

      {onOpenNewWorkModal && selectedFiles.length === 0 && (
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
          className="mt-4 flex items-center justify-center gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-200"
        >
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>សូមរង់ចាំបន្តិច... កំពុងផ្ទុកឯកសារ PDF</span>
        </div>
      )}

      {selectedFiles.length > 0 && (
        <div className="mt-7 pt-7 border-t border-slate-200 dark:border-slate-800 space-y-6">
          {/* Selected Files Toolbar */}
          <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/60 dark:border-slate-700/60 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 shrink-0 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-slate-900 dark:text-white text-sm sm:text-base truncate">
                    {selectedFiles.length === 1
                      ? selectedFiles[0].file.name
                      : `បានជ្រើសឯកសារ PDF ចំនួន ${selectedFiles.length}`}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    ទំហំដើមសរុប៖ {formatBytes(totalSourceSize)} · {totalSourcePages} ទំព័រ
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={addFilesInputRef}
                  type="file"
                  multiple
                  onChange={(e) => {
                    if (e.target.files?.length) void appendPdfFiles(e.target.files, false);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => addFilesInputRef.current?.click()}
                  className="min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/70 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>បន្ថែម PDF ច្រើន</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetWorkspace();
                    onNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
                  }}
                  className="min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>ការងារថ្មី</span>
                </button>
              </div>
            </div>

            {/* Individual File Rows (manage pages / preview / remove) */}
            <div className="divide-y divide-slate-200 dark:divide-slate-700/70 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
              {selectedFiles.map((item, idx) => (
                <div
                  key={item.id}
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                      #{idx + 1} · {item.file.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatBytes(item.file.size)} · {item.pageCount} ទំព័រ
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewTarget({ kind: 'original', itemId: item.id, initialView: 'grid' })
                      }
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/70 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>កែទំព័រ (លុប/បង្វិល/ទទេ)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewTarget({
                          kind: 'original',
                          itemId: item.id,
                          initialView: 'single',
                        })
                      }
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>ពិនិត្យ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSourceItem(item.id)}
                      aria-label={`ដក ${item.file.name} ចេញ`}
                      className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Compression Level Selector */}
          <div>
            <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200 mb-3">
              ជ្រើសរើសកម្រិតនៃការបង្រួមទំហំ៖
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {COMPRESSION_OPTIONS.map((option) => {
                const isSelected = level === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setLevel(option.value)}
                    aria-pressed={isSelected}
                    className={`text-left p-4 rounded-xl border-2 transition-colors flex flex-col justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                      isSelected
                        ? 'border-emerald-600 dark:border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-bold text-slate-900 dark:text-white text-sm">
                          {option.title}
                        </span>
                      </div>
                      <p className={`text-xs font-semibold mb-1.5 ${option.tagColor}`}>
                        {option.tag}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {option.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Page Edit / Enhancement Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
            <div>
              <label
                htmlFor="compress-rotate"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                <RotateCw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>បង្វិលគ្រប់ទំព័រ (កែទិសដៅ)</span>
              </label>
              <select
                id="compress-rotate"
                value={pageRotation}
                onChange={(e) => setPageRotation(Number(e.target.value) as 0 | 90 | 180 | 270)}
                className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value={0}>រក្សាទិសដៅដើម (0°)</option>
                <option value={90}>បង្វិលស្តាំ 90°</option>
                <option value={180}>ត្រឡប់ 180°</option>
                <option value={270}>បង្វិលឆ្វេង 90° (270°)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="compress-tone"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>ជម្រើសពណ៌ច្បាស់ &amp; Scan</span>
              </label>
              <select
                id="compress-tone"
                value={toneFilter}
                onChange={(e) => setToneFilter(e.target.value as ColorTonePreset)}
                className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {COLOR_TONE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Progress Bar */}
          {isCompressing && (
            <div className="space-y-2 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
              <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                <span>{statusText}</span>
                <span>{progressPercent}%</span>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-emerald-600 dark:bg-emerald-500 h-2 rounded-full transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Compression Results */}
          {results.length > 0 && (
            <div className="space-y-3">
              {results.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-3.5">
                  <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-100 tabular-nums">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>បានបង្រួម {results.length} ឯកសារ និងរក្សាទុកលើវេបសាយរួចរាល់</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadAllZip}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileArchive className="w-4 h-4" />
                    <span>ទាញយកទាំងអស់ (ZIP)</span>
                  </button>
                </div>
              )}

              {results.map((res, rIdx) => (
                <div
                  key={res.savedId || res.outName}
                  className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1 text-center lg:text-left min-w-0">
                    <div className="inline-flex items-center gap-2 text-emerald-900 dark:text-emerald-100 font-bold text-sm sm:text-base max-w-full">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">{res.outName}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 text-xs sm:text-sm tabular-nums pt-0.5">
                      <span className="text-slate-500 dark:text-slate-400 line-through">
                        {formatBytes(res.oldSize)}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                      <span className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                        {formatBytes(res.newSize)}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {res.savedPercent > 0
                          ? `បង្រួមបាន ${res.savedPercent}%`
                          : 'ឯកសារនេះមានទំហំតូចបំផុតរួចហើយ'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewTarget({ kind: 'compressed', index: rIdx })}
                      className="min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Eye className="w-4 h-4" />
                      <span>ពិនិត្យលទ្ធផលពេញ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleSharePdf(
                          buildFileFromData(res.bytes, res.outName, 'application/pdf')
                        )
                      }
                      className="min-h-[42px] px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>ចែករំលែក</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerFileDownload(res.bytes, res.outName, 'application/pdf')
                      }
                      className="min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" />
                      <span>ទាញយក</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (res.savedId) {
                          await onDeleteSavedRecord(res.savedId);
                        }
                        setResults((prev) => prev.filter((_, idx) => idx !== rIdx));
                      }}
                      className="min-h-[42px] px-3.5 py-2 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>លុបចេញ</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Start Compression CTA */}
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={handleCompress}
              disabled={isCompressing}
              className="w-full sm:w-auto min-h-[48px] px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 active:scale-[0.99] text-white text-sm sm:text-base font-semibold rounded-xl transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 tabular-nums"
            >
              {isCompressing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>សូមរង់ចាំបន្តិច... កំពុងបង្រួមទំហំ PDF</span>
                </>
              ) : (
                <>
                  <Minimize2 className="w-4 h-4" />
                  <span>
                    {selectedFiles.length > 1
                      ? `ចាប់ផ្តើមបង្រួម PDF (${selectedFiles.length} ឯកសារ)`
                      : 'ចាប់ផ្តើមបង្រួមទំហំ PDF'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <Suspense fallback={<LoadingFallbackModal />}>
      {previewOriginalItem && previewTarget?.kind === 'original' && (
        <PdfPreviewModal
          pdfSource={previewOriginalItem.file}
          fileName={previewOriginalItem.file.name}
          fileSize={previewOriginalItem.file.size}
          initialView={previewTarget.initialView}
          onShare={() => handleSharePdf(previewOriginalItem.file)}
          onDownload={() =>
            triggerFileDownload(
              previewOriginalItem.file,
              previewOriginalItem.file.name,
              'application/pdf'
            )
          }
          onUpdatePdf={(nextBytes, nextPageCount) => {
            const updatedFile = buildFileFromData(
              nextBytes,
              previewOriginalItem.file.name,
              'application/pdf'
            );
            setSelectedFiles((prev) =>
              prev.map((item) =>
                item.id === previewOriginalItem.id
                  ? { ...item, file: updatedFile, pageCount: nextPageCount }
                  : item
              )
            );
            setResults([]);
          }}
          onNotify={onNotify}
          onClose={() => setPreviewTarget(null)}
        />
      )}

      {previewCompressedItem && previewTarget?.kind === 'compressed' && (
        <PdfPreviewModal
          pdfSource={previewCompressedItem.bytes}
          fileName={previewCompressedItem.outName}
          fileSize={previewCompressedItem.newSize}
          initialView="single"
          onShare={() =>
            handleSharePdf(
              buildFileFromData(
                previewCompressedItem.bytes,
                previewCompressedItem.outName,
                'application/pdf'
              )
            )
          }
          onDownload={() =>
            triggerFileDownload(
              previewCompressedItem.bytes,
              previewCompressedItem.outName,
              'application/pdf'
            )
          }
          onUpdatePdf={async (nextBytes, nextPageCount) => {
            const newSize = nextBytes.byteLength;
            const savedBytes = previewCompressedItem.oldSize - newSize;
            const savedPercent =
              savedBytes > 0 ? Math.round((savedBytes / previewCompressedItem.oldSize) * 100) : 0;
            const nextId =
              previewCompressedItem.savedId ||
              `compress-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const pdfBlob = new Blob([new Uint8Array(nextBytes)], { type: 'application/pdf' });
            await onSaveRecord({
              id: nextId,
              source: 'compress',
              title: previewCompressedItem.outName,
              fileName: previewCompressedItem.outName,
              mimeType: 'application/pdf',
              size: newSize,
              pageCount: nextPageCount,
              createdAt: Date.now(),
              blob: pdfBlob,
            });
            setResults((prev) =>
              prev.map((r, idx) =>
                idx === previewTarget.index
                  ? {
                      ...r,
                      savedId: nextId,
                      bytes: nextBytes,
                      newSize,
                      savedPercent,
                    }
                  : r
              )
            );
          }}
          onNotify={onNotify}
          onClose={() => setPreviewTarget(null)}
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
