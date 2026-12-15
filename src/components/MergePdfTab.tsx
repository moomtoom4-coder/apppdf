import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Download,
  Eye,
  FilePlus2,
  FileText,
  FolderCheck,
  Layers,
  LayoutGrid,
  Loader2,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  MergePageSizeMode,
  MergePdfItem,
  MergedPdfResult,
  SavedFileRecord,
  ToastType,
} from '../types';
import {
  formatBytes,
  getPdfJs,
  isPdfFile,
  mapWithConcurrency,
  mergePdfDocuments,
  parsePageRange,
  triggerFileDownload,
} from '../utils/pdfUtils';
import { buildFileFromData, shareFilesNative } from '../utils/shareUtils';
import { DropZone } from './DropZone';
import { LoadingFallbackModal } from './LoadingFallbackModal';

const PdfPreviewModal = lazy(() =>
  import('./PdfPreviewModal').then((m) => ({ default: m.PdfPreviewModal }))
);
const ShareSheetModal = lazy(() =>
  import('./ShareSheetModal').then((m) => ({ default: m.ShareSheetModal }))
);

interface MergePdfTabProps {
  resetNonce?: number;
  savedPdfRecords: SavedFileRecord[];
  onOpenNewWorkModal?: () => void;
  onNotify: (message: string, type?: ToastType) => void;
  onSaveRecord: (record: SavedFileRecord) => Promise<void>;
  onDeleteSavedRecord: (id: string) => Promise<void>;
}

export function MergePdfTab({
  resetNonce,
  savedPdfRecords,
  onOpenNewWorkModal,
  onNotify,
  onSaveRecord,
  onDeleteSavedRecord,
}: MergePdfTabProps) {
  const [pdfItems, setPdfItems] = useState<MergePdfItem[]>([]);
  const [outputName, setOutputName] = useState<string>('merged_pdfs');
  const [pageSizeMode, setPageSizeMode] = useState<MergePageSizeMode>('original');
  const [showSavedPicker, setShowSavedPicker] = useState<boolean>(false);
  const [selectedSavedIds, setSelectedSavedIds] = useState<string[]>([]);

  const [isLoadingFiles, setIsLoadingFiles] = useState<boolean>(false);
  const [isMerging, setIsMerging] = useState<boolean>(false);
  const [statusText, setStatusText] = useState<string>('');
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [mergedResult, setMergedResult] = useState<MergedPdfResult | null>(null);

  const [previewState, setPreviewState] = useState<{
    id: string;
    initialView: 'single' | 'grid';
  } | null>(null);
  const [showMergedPreview, setShowMergedPreview] = useState<boolean>(false);
  const [sharePayload, setSharePayload] = useState<{ files: File[]; title: string } | null>(null);

  const addMoreInputRef = useRef<HTMLInputElement | null>(null);

  const resetWorkspace = useCallback(() => {
    setPdfItems([]);
    setOutputName('merged_pdfs');
    setPageSizeMode('original');
    setShowSavedPicker(false);
    setSelectedSavedIds([]);
    setStatusText('');
    setProgressPercent(0);
    setMergedResult(null);
    setPreviewState(null);
    setShowMergedPreview(false);
  }, []);

  useEffect(() => {
    if (!resetNonce) return;
    resetWorkspace();
  }, [resetNonce, resetWorkspace]);

  const appendPdfFiles = async (files: File[]) => {
    const validPdfs = files.filter(isPdfFile);

    if (validPdfs.length === 0) {
      onNotify('សូមជ្រើសរើសឯកសារប្រភេទ PDF ប៉ុណ្ណោះ!', 'error');
      return;
    }

    setIsLoadingFiles(true);
    try {
      const pdfjsLib = await getPdfJs();
      let failedCount = 0;

      const results = await mapWithConcurrency(validPdfs, 4, async (file) => {
        try {
          const buffer = await file.arrayBuffer();
          const doc = await pdfjsLib.getDocument({ data: buffer, disableFontFace: true }).promise;
          return {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
            file,
            name: file.name,
            size: file.size,
            pageCount: doc.numPages,
            pageRange: '',
          } as MergePdfItem;
        } catch (err) {
          console.error(`Failed reading PDF ${file.name}:`, err);
          failedCount++;
          return null;
        }
      });

      const loadedItems = results.filter((item): item is MergePdfItem => item !== null);

      if (loadedItems.length > 0) {
        setPdfItems((prev) => [...prev, ...loadedItems]);
        setMergedResult(null);
        onNotify(`បានបញ្ចូលឯកសារ PDF ចំនួន ${loadedItems.length} ឯកសារ`, 'success');
      }

      if (failedCount > 0) {
        onNotify(`មានឯកសារ ${failedCount} មិនអាចអានបាន (អាចជាប់ពាក្យសម្ងាត់ ឬខូច)!`, 'error');
      }
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleFilesSelected = (fileList: FileList) => {
    void appendPdfFiles(Array.from(fileList));
  };

  const toggleSavedSelection = (id: string) => {
    setSelectedSavedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleAddSelectedFromSaved = async () => {
    if (selectedSavedIds.length === 0) return;
    const chosenRecords = savedPdfRecords.filter((rec) => selectedSavedIds.includes(rec.id));
    const files = chosenRecords.map((rec) =>
      buildFileFromData(rec.blob, rec.fileName, 'application/pdf')
    );
    await appendPdfFiles(files);
    setSelectedSavedIds([]);
    setShowSavedPicker(false);
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= pdfItems.length) return;
    setPdfItems((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
    setMergedResult(null);
  };

  const removeItem = (id: string) => {
    setPdfItems((prev) => prev.filter((item) => item.id !== id));
    setMergedResult(null);
  };

  const updatePageRange = (id: string, value: string) => {
    setPdfItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, pageRange: value } : item))
    );
    setMergedResult(null);
  };

  const clearAll = () => {
    setPdfItems([]);
    setMergedResult(null);
    setShowSavedPicker(false);
    setSelectedSavedIds([]);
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

  const parsedItems = pdfItems.map((item) => ({
    item,
    parsed: parsePageRange(item.pageRange, item.pageCount),
  }));

  const hasInvalidRange = parsedItems.some((entry) => !entry.parsed.isValid);
  const totalSelectedPages = parsedItems.reduce(
    (sum, entry) => sum + (entry.parsed.isValid ? entry.parsed.indices.length : 0),
    0
  );
  const totalSourceBytes = pdfItems.reduce((sum, item) => sum + item.size, 0);

  const handleMerge = async () => {
    if (pdfItems.length === 0 || isMerging) return;

    if (hasInvalidRange) {
      onNotify('សូមពិនិត្យលេខទំព័រដែលបានវាយបញ្ចូលឡើងវិញ (ឧ. 1-3, 5)!', 'error');
      return;
    }

    if (totalSelectedPages === 0) {
      onNotify('មិនមានទំព័រណាមួយត្រូវបានជ្រើសរើសសម្រាប់ផ្តុំទេ!', 'error');
      return;
    }

    setIsMerging(true);
    setMergedResult(null);
    setProgressPercent(0);
    setStatusText('កំពុងរៀបចំផ្តុំឯកសារ PDF...');

    try {
      const inputs = parsedItems.map(({ item, parsed }) => ({
        file: item.file,
        name: item.name,
        pageIndices: parsed.indices,
      }));

      const { bytes, pageCount } = await mergePdfDocuments(
        inputs,
        pageSizeMode,
        (currentIdx, total, fileName) => {
          setStatusText(`កំពុងបញ្ចូលឯកសារទី ${currentIdx} នៃ ${total} (${fileName})...`);
          setProgressPercent(Math.round(((currentIdx - 0.5) / total) * 90));
        }
      );

      setProgressPercent(100);
      setStatusText('កំពុងរក្សាទុកឯកសារចុងក្រោយ...');

      const safeBase = (outputName.trim() || 'merged_pdfs').replace(/\.pdf$/i, '');
      const fullName = `${safeBase}.pdf`;
      const savedId = `merge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const pdfBlob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });

      await onSaveRecord({
        id: savedId,
        source: 'merge',
        title: fullName,
        fileName: fullName,
        mimeType: 'application/pdf',
        size: bytes.byteLength,
        pageCount,
        createdAt: Date.now(),
        blob: pdfBlob,
      });

      setMergedResult({
        savedId,
        bytes,
        fileName: fullName,
        size: bytes.byteLength,
        pageCount,
        sourceCount: pdfItems.length,
      });

      onNotify('បានផ្តុំ និងរក្សាទុក PDF លើវេបសាយរួចរាល់ (មិនទាន់ទាញយកទេ)!', 'success');
    } catch (error) {
      console.error(error);
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'មានបញ្ហាក្នុងការផ្តុំឯកសារ PDF!';
      onNotify(message, 'error');
    } finally {
      setIsMerging(false);
    }
  };

  const activePreviewItem = previewState
    ? pdfItems.find((item) => item.id === previewState.id) || null
    : null;

  return (
    <section
      aria-labelledby="merge-pdf-heading"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-8 transition-colors"
    >
      <div className="max-w-2xl mx-auto text-center mb-6">
        <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 mb-2.5 md:hidden">
          <Layers className="w-5 h-5" />
        </div>
        <h2
          id="merge-pdf-heading"
          className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white mb-1.5"
        >
          ផ្តុំឯកសារ PDF ច្រើន ទៅជាឯកសារ PDF តែមួយ
        </h2>
        <p className="text-slate-600 dark:text-slate-400 text-xs sm:text-sm leading-relaxed">
          ជ្រើសរើស PDF ច្រើនក្នុងពេលតែមួយ លុប បង្វិល ឬបន្ថែមទំព័រទទេក្នុងឯកសារនីមួយៗ រួចផ្តុំបញ្ចូលគ្នាដោយរក្សាគុណភាពច្បាស់ ១០០%។
        </p>
      </div>

      <DropZone
        multiple
        onFilesSelected={handleFilesSelected}
        title="ចុចទីនេះ ឬទាញឯកសារ PDF ច្រើនមកទម្លាក់"
        subtitle="ជ្រើស .PDF ច្រើនក្នុងពេលតែមួយ (លើទូរស័ព្ទ៖ ចុចសង្កត់លើឯកសារ ១ ដើម្បីធីកជ្រើសច្រើន)"
        accentColor="teal"
        icon={<Layers className="w-6 h-6 sm:w-7 sm:h-7" />}
      />

      {/* Quick Actions Row */}
      <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
        {savedPdfRecords.length > 0 && (
          <button
            type="button"
            onClick={() => setShowSavedPicker((prev) => !prev)}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-teal-200 dark:border-teal-800/80 bg-teal-50/70 dark:bg-teal-950/40 hover:bg-teal-100/80 dark:hover:bg-teal-900/50 text-teal-700 dark:text-teal-300 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap tabular-nums"
          >
            <FolderCheck className="w-4 h-4 shrink-0" />
            <span>ជ្រើសច្រើនពី ឯកសាររក្សាទុក ({savedPdfRecords.length})</span>
          </button>
        )}
        {onOpenNewWorkModal && pdfItems.length === 0 && (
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

      {isLoadingFiles && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-center justify-center gap-2.5 rounded-xl border border-teal-200 dark:border-teal-800/70 bg-teal-50/70 dark:bg-teal-950/40 px-4 py-3 text-xs sm:text-sm font-semibold text-teal-800 dark:text-teal-200"
        >
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>សូមរង់ចាំបន្តិច... កំពុងផ្ទុកឯកសារ PDF</span>
        </div>
      )}

      {/* Multi-Select Picker from Saved PDFs */}
      {showSavedPicker && savedPdfRecords.length > 0 && (
        <div className="mt-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200">
              ធីកជ្រើសរើស PDF ច្រើនពី «ឯកសាររក្សាទុក» ក្នុងពេលតែមួយ៖
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (selectedSavedIds.length === savedPdfRecords.length) {
                    setSelectedSavedIds([]);
                  } else {
                    setSelectedSavedIds(savedPdfRecords.map((r) => r.id));
                  }
                }}
                className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/70"
              >
                {selectedSavedIds.length === savedPdfRecords.length
                  ? 'ដកការជ្រើសទាំងអស់'
                  : 'ជ្រើសទាំងអស់'}
              </button>
              <button
                type="button"
                onClick={() => setShowSavedPicker(false)}
                className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                បិទ
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-0.5">
            {savedPdfRecords.map((rec) => {
              const checked = selectedSavedIds.includes(rec.id);
              return (
                <button
                  key={rec.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggleSavedSelection(rec.id)}
                  className={`min-h-[50px] text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2.5 ${
                    checked
                      ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-teal-400 dark:hover:border-teal-600'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                        checked
                          ? 'bg-teal-600 border-teal-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                      }`}
                    >
                      {checked && <Check className="w-3.5 h-3.5" />}
                    </span>
                    <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {rec.fileName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {rec.pageCount} ទំព័រ · {formatBytes(rec.size)}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={selectedSavedIds.length === 0}
              onClick={() => void handleAddSelectedFromSaved()}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 tabular-nums"
            >
              <Plus className="w-4 h-4" />
              <span>បន្ថែមឯកសារដែលបានជ្រើស ({selectedSavedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {pdfItems.length > 0 && (
        <div className="mt-7 pt-7 border-t border-slate-200 dark:border-slate-800 space-y-5">
          {/* Controls Toolbar */}
          <div className="flex flex-col gap-4 bg-slate-50 dark:bg-slate-800/60 p-3.5 sm:p-4 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="merge-output-name"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  ឈ្មោះឯកសារ PDF ចុងក្រោយ
                </label>
                <input
                  id="merge-output-name"
                  type="text"
                  value={outputName}
                  onChange={(e) => {
                    setOutputName(e.target.value);
                    setMergedResult(null);
                  }}
                  placeholder="merged_pdfs"
                  className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label
                  htmlFor="merge-page-size"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  ទំហំទំព័រពេលផ្តុំ
                </label>
                <select
                  id="merge-page-size"
                  value={pageSizeMode}
                  onChange={(e) => {
                    setPageSizeMode(e.target.value as MergePageSizeMode);
                    setMergedResult(null);
                  }}
                  className="w-full min-h-[40px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="original">រក្សាទំហំ និងគុណភាពដើម ១០០% (ណែនាំ)</option>
                  <option value="a4">សម្របទំហំក្រដាស A4 ស្មើគ្នា (ច្បាស់ Vector)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
              <input
                ref={addMoreInputRef}
                type="file"
                multiple
                onChange={(e) => {
                  if (e.target.files?.length) handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => addMoreInputRef.current?.click()}
                className="min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>បន្ថែម PDF ច្រើន</span>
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
                className="min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>ការងារថ្មី</span>
              </button>
            </div>
          </div>

          {/* Unboxed Summary Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            <span className="tabular-nums font-medium">
              ចំនួនឯកសារ៖ {pdfItems.length} · ទំព័រសរុបដែលត្រូវផ្តុំ៖ {totalSelectedPages} ទំព័រ
            </span>
            <span className="tabular-nums text-slate-500 dark:text-slate-400">
              ទំហំសរុប · {formatBytes(totalSourceBytes)}
            </span>
          </div>

          {/* Ordered PDF Queue */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {parsedItems.map(({ item, parsed }, index) => (
              <div
                key={item.id}
                className="p-3.5 sm:p-4 bg-white dark:bg-slate-900 flex flex-col gap-3 transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 shrink-0 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-bold text-xs sm:text-sm tabular-nums flex items-center justify-center">
                      #{index + 1}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
                        {item.name}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{item.pageCount} ទំព័រ</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatBytes(item.size)}</span>
                        {parsed.isValid ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-teal-700 dark:text-teal-400 font-medium">
                              ដាក់បញ្ចូល {parsed.indices.length} ទំព័រ
                            </span>
                          </>
                        ) : (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">
                              លេខទំព័រមិនត្រឹមត្រូវ (1–{item.pageCount})
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Reorder / Manage Pages / Preview / Remove Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveItem(index, -1)}
                      disabled={index === 0}
                      title="រំកិលឡើងលើ"
                      aria-label={`រំកិលឯកសារទី ${index + 1} ឡើងលើ`}
                      className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveItem(index, 1)}
                      disabled={index === pdfItems.length - 1}
                      title="រំកិលចុះក្រោម"
                      aria-label={`រំកិលឯកសារទី ${index + 1} ចុះក្រោម`}
                      className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewState({ id: item.id, initialView: 'grid' })}
                      title="លុប · បង្វិល · បន្ថែមទំព័រទទេ"
                      className="min-h-[38px] px-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/70 text-teal-700 dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                      <span>កែទំព័រ (លុប/បង្វិល/ទទេ)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewState({ id: item.id, initialView: 'single' })}
                      title="ពិនិត្យ PDF ពេញ"
                      aria-label={`ពិនិត្យឯកសារទី ${index + 1}`}
                      className="min-h-[38px] px-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/70 text-blue-700 dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>ពិនិត្យ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      title="ដកចេញ"
                      aria-label={`ដកឯកសារទី ${index + 1} ចេញ`}
                      className="min-h-[38px] min-w-[38px] rounded-lg text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Optional Page Range Selector */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:pl-12">
                  <label
                    htmlFor={`merge-range-${item.id}`}
                    className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
                  >
                    ជ្រើសទំព័រ (បើទទេ = ទាំងអស់)៖
                  </label>
                  <input
                    id={`merge-range-${item.id}`}
                    type="text"
                    value={item.pageRange}
                    onChange={(e) => updatePageRange(item.id, e.target.value)}
                    placeholder={`ឧ. 1-${item.pageCount} ឬ 1-2, 4`}
                    className={`w-full sm:max-w-xs min-h-[36px] bg-slate-50 dark:bg-slate-800/70 border rounded-lg px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                      parsed.isValid
                        ? 'border-slate-200 dark:border-slate-700 focus:ring-teal-600'
                        : 'border-rose-400 dark:border-rose-600 focus:ring-rose-500'
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Progress Bar */}
          {isMerging && (
            <div className="space-y-2 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
              <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                <span>{statusText}</span>
                <span>{progressPercent}%</span>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-teal-600 dark:bg-teal-500 h-2 rounded-full transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Merged Result Banner */}
          {mergedResult && (
            <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                <div className="min-w-0">
                  <p className="text-sm sm:text-base font-bold text-emerald-950 dark:text-emerald-100 truncate">
                    {mergedResult.fileName}
                  </p>
                  <p className="text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 tabular-nums">
                    ផ្តុំពី {mergedResult.sourceCount} ឯកសារ · {mergedResult.pageCount} ទំព័រ ·{' '}
                    {formatBytes(mergedResult.size)} · រក្សាទុកលើវេបសាយរួចរាល់ (ទុកសិន)
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMergedPreview(true)}
                  className="min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Eye className="w-4 h-4" />
                  <span>ពិនិត្យ PDF ពេញ</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleSharePdf(
                      buildFileFromData(
                        mergedResult.bytes,
                        mergedResult.fileName,
                        'application/pdf'
                      )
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
                    triggerFileDownload(
                      mergedResult.bytes,
                      mergedResult.fileName,
                      'application/pdf'
                    )
                  }
                  className="min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>ទាញយក</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (mergedResult.savedId) {
                      await onDeleteSavedRecord(mergedResult.savedId);
                    }
                    setMergedResult(null);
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
                  className="col-span-2 sm:col-span-1 min-h-[42px] px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>បង្កើត ការងារថ្មី</span>
                </button>
              </div>
            </div>
          )}

          {/* Merge CTA */}
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={handleMerge}
              disabled={isMerging || hasInvalidRange || totalSelectedPages === 0}
              className="w-full sm:w-auto min-h-[48px] px-6 py-3 bg-teal-600 hover:bg-teal-700 disabled:opacity-60 active:scale-[0.99] text-white text-sm sm:text-base font-semibold rounded-xl transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 tabular-nums"
            >
              {isMerging ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>សូមរង់ចាំបន្តិច... កំពុងផ្តុំឯកសារ PDF</span>
                </>
              ) : (
                <>
                  <Layers className="w-4 h-4" />
                  <span>ផ្តុំឯកសារ PDF ({pdfItems.length} ឯកសារ)</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <Suspense fallback={<LoadingFallbackModal />}>
      {activePreviewItem && previewState && (
        <PdfPreviewModal
          pdfSource={activePreviewItem.file}
          fileName={activePreviewItem.name}
          fileSize={activePreviewItem.size}
          initialView={previewState.initialView}
          onShare={() => handleSharePdf(activePreviewItem.file)}
          onDownload={() =>
            triggerFileDownload(
              activePreviewItem.file,
              activePreviewItem.name,
              'application/pdf'
            )
          }
          onUpdatePdf={(nextBytes, nextPageCount) => {
            const updatedFile = buildFileFromData(
              nextBytes,
              activePreviewItem.name,
              'application/pdf'
            );
            setPdfItems((prev) =>
              prev.map((item) =>
                item.id === activePreviewItem.id
                  ? {
                      ...item,
                      file: updatedFile,
                      size: updatedFile.size,
                      pageCount: nextPageCount,
                      pageRange: nextPageCount !== item.pageCount ? '' : item.pageRange,
                    }
                  : item
              )
            );
            setMergedResult(null);
          }}
          onNotify={onNotify}
          onClose={() => setPreviewState(null)}
        />
      )}

      {showMergedPreview && mergedResult && (
        <PdfPreviewModal
          pdfSource={mergedResult.bytes}
          fileName={mergedResult.fileName}
          fileSize={mergedResult.size}
          onShare={() =>
            handleSharePdf(
              buildFileFromData(mergedResult.bytes, mergedResult.fileName, 'application/pdf')
            )
          }
          onDownload={() =>
            triggerFileDownload(
              mergedResult.bytes,
              mergedResult.fileName,
              'application/pdf'
            )
          }
          onUpdatePdf={async (nextBytes, nextPageCount) => {
            const nextId =
              mergedResult.savedId ||
              `merge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const pdfBlob = new Blob([new Uint8Array(nextBytes)], { type: 'application/pdf' });
            await onSaveRecord({
              id: nextId,
              source: 'merge',
              title: mergedResult.fileName,
              fileName: mergedResult.fileName,
              mimeType: 'application/pdf',
              size: nextBytes.byteLength,
              pageCount: nextPageCount,
              createdAt: Date.now(),
              blob: pdfBlob,
            });
            setMergedResult({
              ...mergedResult,
              savedId: nextId,
              bytes: nextBytes,
              size: nextBytes.byteLength,
              pageCount: nextPageCount,
            });
          }}
          onNotify={onNotify}
          onClose={() => setShowMergedPreview(false)}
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
