import { useCallback, useEffect, useRef, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  FileArchive,
  FilePlus2,
  FileText,
  Loader2,
  Minimize2,
  RotateCw,
  Share2,
  SlidersHorizontal,
  Trash2,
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
  getSafePdfRenderScale,
  pdfjsLib,
  triggerFileDownload,
} from '../utils/pdfUtils';
import { applyToneAndAdjustments, COLOR_TONE_OPTIONS } from '../utils/scanUtils';
import { buildFileFromData, shareFilesNative } from '../utils/shareUtils';
import { DropZone } from './DropZone';
import { PdfPreviewModal } from './PdfPreviewModal';
import { ShareSheetModal } from './ShareSheetModal';

interface CompressPdfTabProps {
  resetNonce?: number;
  onOpenNewWorkModal?: () => void;
  onNotify: (message: string, type?: ToastType) => void;
  onSaveRecord: (record: SavedFileRecord) => Promise<void>;
  onDeleteSavedRecord: (id: string) => Promise<void>;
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
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState<number>(0);
  const [level, setLevel] = useState<CompressLevel>('medium');
  const [pageRotation, setPageRotation] = useState<0 | 90 | 180 | 270>(0);
  const [toneFilter, setToneFilter] = useState<ColorTonePreset>('normal');
  const [isCompressing, setIsCompressing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [result, setResult] = useState<CompressionResult | null>(null);

  const [previewMode, setPreviewMode] = useState<'original' | 'compressed' | null>(null);
  const [sharePayload, setSharePayload] = useState<{ files: File[]; title: string } | null>(null);

  const changeFileInputRef = useRef<HTMLInputElement | null>(null);

  const resetWorkspace = useCallback(() => {
    setSelectedFile(null);
    setPageCount(0);
    setLevel('medium');
    setPageRotation(0);
    setToneFilter('normal');
    setStatusText('');
    setProgressPercent(0);
    setResult(null);
    setPreviewMode(null);
  }, []);

  useEffect(() => {
    if (!resetNonce) return;
    resetWorkspace();
  }, [resetNonce, resetWorkspace]);

  const handleFileSelected = async (files: FileList) => {
    const file = files[0];
    if (!file || file.type !== 'application/pdf') {
      onNotify('សូមជ្រើសរើសឯកសារប្រភេទ PDF ប៉ុណ្ណោះ!', 'error');
      return;
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const loadedDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      setSelectedFile(file);
      setPageCount(loadedDoc.numPages);
      setResult(null);
      setProgressPercent(0);
      setPageRotation(0);
      setToneFilter('normal');
    } catch (error) {
      console.error(error);
      onNotify('មិនអាចអានឯកសារ PDF នេះបានទេ!', 'error');
    }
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
    if (!selectedFile || isCompressing) return;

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
    setResult(null);
    setProgressPercent(0);
    setStatusText('កំពុងវិភាគ និងបង្រួមទំហំទំព័រ...');

    try {
      const arrayBuffer = await selectedFile.arrayBuffer();
      const srcPdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const totalPages = srcPdf.numPages;

      const newPdfDoc = await PDFDocument.create();

      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        setStatusText(`កំពុងបង្ហាប់ទំព័រទី ${pageNum} នៃ ${totalPages}...`);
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

        setProgressPercent(Math.round((pageNum / totalPages) * 100));
      }

      setStatusText('កំពុងរៀបចំឯកសារចុងក្រោយ...');
      let compressedBytes = await newPdfDoc.save({ useObjectStreams: true });
      const oldSize = selectedFile.size;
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
      const outName = selectedFile.name.replace(/\.pdf$/i, '_compressed.pdf');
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

      setResult({
        savedId,
        bytes: compressedBytes,
        oldSize,
        newSize,
        savedPercent,
        outName,
      });

      onNotify('បានបង្រួម និងរក្សាទុក PDF លើវេបសាយរួចរាល់ (មិនទាន់ទាញយកទេ)!', 'success');
    } catch (error) {
      console.error(error);
      onNotify('មានបញ្ហាក្នុងការបង្រួមទំហំ PDF!', 'error');
    } finally {
      setIsCompressing(false);
    }
  };

  return (
    <section
      aria-labelledby="compress-heading"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-8 transition-colors"
    >
      <div className="max-w-2xl mx-auto text-center mb-6">
        <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 mb-2.5 sm:hidden">
          <Minimize2 className="w-5 h-5" />
        </div>
        <h2
          id="compress-heading"
          className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white mb-1.5"
        >
          បង្រួមទំហំ PDF ឲ្យតូច តែរក្សាគុណភាពច្បាស់
        </h2>
        <p className="text-slate-600 dark:text-slate-400 text-xs sm:text-sm leading-relaxed">
          កាត់បន្ថយទំហំឯកសារ PDF ពិនិត្យមើលពេញ កែសម្រួលទំព័រ រួចទាញយក ឬចែករំលែកផ្ទាល់ទៅ Telegram។
        </p>
      </div>

      <DropZone
        accept="application/pdf"
        onFilesSelected={handleFileSelected}
        title="ចុចទីនេះ ឬទាញឯកសារ PDF មកទម្លាក់"
        subtitle="គាំទ្រឯកសារ .PDF"
        accentColor="emerald"
        icon={<FileArchive className="w-6 h-6 sm:w-7 sm:h-7" />}
      />

      {onOpenNewWorkModal && !selectedFile && (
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

      {selectedFile && (
        <div className="mt-7 pt-7 border-t border-slate-200 dark:border-slate-800 space-y-6">
          {/* Selected File Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 shrink-0 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-slate-900 dark:text-white text-sm sm:text-base truncate">
                  {selectedFile.name}
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  ទំហំដើម៖ {formatBytes(selectedFile.size)} · {pageCount} ទំព័រ
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewMode('original')}
                className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Eye className="w-4 h-4" />
                <span>ពិនិត្យ PDF ពេញ</span>
              </button>

              <input
                ref={changeFileInputRef}
                type="file"
                accept="application/pdf"
                onChange={(e) => {
                  if (e.target.files?.length) handleFileSelected(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => changeFileInputRef.current?.click()}
                className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/70 rounded-lg transition-colors whitespace-nowrap"
              >
                ផ្លាស់ប្តូរឯកសារ
              </button>
              <button
                type="button"
                onClick={() => {
                  resetWorkspace();
                  onNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
                }}
                className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>ការងារថ្មី</span>
              </button>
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

          {/* Compression Result Banner */}
          {result && (
            <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1 text-center lg:text-left">
                <div className="inline-flex items-center gap-2 text-emerald-900 dark:text-emerald-100 font-bold text-sm sm:text-base">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>បង្រួម និងរក្សាទុកលើវេបសាយរួចរាល់ (ទុកសិន)</span>
                </div>
                <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 text-xs sm:text-sm tabular-nums pt-0.5">
                  <span className="text-slate-500 dark:text-slate-400 line-through">
                    {formatBytes(result.oldSize)}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  <span className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                    {formatBytes(result.newSize)}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {result.savedPercent > 0
                      ? `បង្រួមបាន ${result.savedPercent}%`
                      : 'ឯកសារនេះមានទំហំតូចបំផុតរួចហើយ'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewMode('compressed')}
                  className="min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Eye className="w-4 h-4" />
                  <span>ពិនិត្យលទ្ធផលពេញ</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleSharePdf(
                      buildFileFromData(result.bytes, result.outName, 'application/pdf')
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
                    triggerFileDownload(result.bytes, result.outName, 'application/pdf')
                  }
                  className="min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>ទាញយក</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (result.savedId) {
                      await onDeleteSavedRecord(result.savedId);
                    }
                    setResult(null);
                  }}
                  className="min-h-[42px] px-3.5 py-2 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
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
                  className="col-span-2 sm:col-span-1 min-h-[42px] px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>បង្កើត ការងារថ្មី</span>
                </button>
              </div>
            </div>
          )}

          {/* Start Compression CTA */}
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={handleCompress}
              disabled={isCompressing}
              className="w-full sm:w-auto min-h-[48px] px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 active:scale-[0.99] text-white text-sm sm:text-base font-semibold rounded-xl transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              {isCompressing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>កំពុងបង្រួមទំហំ PDF...</span>
                </>
              ) : (
                <>
                  <Minimize2 className="w-4 h-4" />
                  <span>ចាប់ផ្តើមបង្រួមទំហំ PDF</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {previewMode === 'original' && selectedFile && (
        <PdfPreviewModal
          pdfSource={selectedFile}
          fileName={selectedFile.name}
          fileSize={selectedFile.size}
          onShare={() => handleSharePdf(selectedFile)}
          onDownload={() =>
            triggerFileDownload(selectedFile, selectedFile.name, 'application/pdf')
          }
          onUpdatePdf={(nextBytes) => {
            const updatedFile = buildFileFromData(nextBytes, selectedFile.name, 'application/pdf');
            setSelectedFile(updatedFile);
            setResult(null);
          }}
          onNotify={onNotify}
          onClose={() => setPreviewMode(null)}
        />
      )}

      {previewMode === 'compressed' && result && (
        <PdfPreviewModal
          pdfSource={result.bytes}
          fileName={result.outName}
          fileSize={result.newSize}
          onShare={() =>
            handleSharePdf(buildFileFromData(result.bytes, result.outName, 'application/pdf'))
          }
          onDownload={() =>
            triggerFileDownload(result.bytes, result.outName, 'application/pdf')
          }
          onUpdatePdf={async (nextBytes) => {
            const newSize = nextBytes.byteLength;
            const savedBytes = result.oldSize - newSize;
            const savedPercent =
              savedBytes > 0 ? Math.round((savedBytes / result.oldSize) * 100) : 0;
            const nextId =
              result.savedId || `compress-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const pdfBlob = new Blob([new Uint8Array(nextBytes)], { type: 'application/pdf' });
            await onSaveRecord({
              id: nextId,
              source: 'compress',
              title: result.outName,
              fileName: result.outName,
              mimeType: 'application/pdf',
              size: newSize,
              pageCount,
              createdAt: Date.now(),
              blob: pdfBlob,
            });
            setResult({
              ...result,
              savedId: nextId,
              bytes: nextBytes,
              newSize,
              savedPercent,
            });
          }}
          onNotify={onNotify}
          onClose={() => setPreviewMode(null)}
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
