import { lazy, Suspense, useEffect, useState } from 'react';
import {
  Download,
  Eye,
  FileArchive,
  FileImage,
  FilePlus2,
  FileText,
  FolderOpen,
  Loader2,
  Share2,
  Trash2,
} from 'lucide-react';
import { SavedFileRecord, SavedFileSource, TabId, ToastType } from '../types';
import { formatBytes, triggerFileDownload } from '../utils/pdfUtils';
import { buildFileFromData, shareFilesNative } from '../utils/shareUtils';
import type { PreviewGalleryItem } from './FullscreenPreviewModal';
import { LoadingFallbackModal } from './LoadingFallbackModal';

const FullscreenPreviewModal = lazy(() =>
  import('./FullscreenPreviewModal').then((m) => ({ default: m.FullscreenPreviewModal }))
);
const PdfPreviewModal = lazy(() =>
  import('./PdfPreviewModal').then((m) => ({ default: m.PdfPreviewModal }))
);
const ShareSheetModal = lazy(() =>
  import('./ShareSheetModal').then((m) => ({ default: m.ShareSheetModal }))
);

interface SavedFilesTabProps {
  records: SavedFileRecord[];
  isLoading: boolean;
  onOpenNewWorkModal?: () => void;
  onSaveRecord: (record: SavedFileRecord) => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onSwitchTab: (tab: TabId) => void;
  onNotify: (message: string, type?: ToastType) => void;
}

const SOURCE_LABELS: Record<SavedFileSource, string> = {
  img2pdf: 'រូបភាព ➔ PDF',
  pdf2img: 'PDF ➔ រូបភាព',
  merge: 'ផ្តុំ PDF ច្រើន',
  compress: 'បង្រួម PDF',
};

function formatTimestamp(ts: number): string {
  try {
    return new Intl.DateTimeFormat('km-KH', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function SavedFilesTab({
  records,
  isLoading,
  onOpenNewWorkModal,
  onSaveRecord,
  onDeleteRecord,
  onClearAll,
  onSwitchTab,
  onNotify,
}: SavedFilesTabProps) {
  const [filter, setFilter] = useState<'all' | SavedFileSource>('all');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const [previewPdfRecord, setPreviewPdfRecord] = useState<{
    record: SavedFileRecord;
    bytes: Uint8Array;
  } | null>(null);

  const [previewGallery, setPreviewGallery] = useState<{
    record: SavedFileRecord;
    items: PreviewGalleryItem[];
    index: number;
  } | null>(null);

  const [sharePayload, setSharePayload] = useState<{ files: File[]; title: string } | null>(null);

  useEffect(() => {
    return () => {
      if (previewGallery) {
        previewGallery.items.forEach((i) => URL.revokeObjectURL(i.url));
      }
    };
  }, [previewGallery]);

  const filteredRecords =
    filter === 'all' ? records : records.filter((r) => r.source === filter);

  const handleShareRecord = async (record: SavedFileRecord) => {
    const file = buildFileFromData(record.blob, record.fileName, record.mimeType);
    const status = await shareFilesNative(
      { files: [file], title: record.fileName, text: record.title },
      onNotify
    );
    if (status === 'unsupported') {
      setSharePayload({ files: [file], title: record.fileName });
    }
  };

  const handleOpenPreview = async (record: SavedFileRecord) => {
    if (record.mimeType === 'application/pdf') {
      const buffer = await record.blob.arrayBuffer();
      setPreviewPdfRecord({
        record,
        bytes: new Uint8Array(buffer),
      });
      return;
    }

    if (record.extraImages && record.extraImages.length > 0) {
      const items: PreviewGalleryItem[] = record.extraImages.map((img, idx) => ({
        id: `${record.id}-img-${idx}`,
        url: URL.createObjectURL(img.blob),
        name: img.fileName,
        size: img.size,
        label: `ទំព័រទី ${idx + 1} — ${img.fileName}`,
      }));
      setPreviewGallery({ record, items, index: 0 });
    }
  };

  const closeGallery = () => {
    if (previewGallery) {
      previewGallery.items.forEach((i) => URL.revokeObjectURL(i.url));
    }
    setPreviewGallery(null);
  };

  const totalStorageUsed = records.reduce((acc, item) => acc + item.size, 0);

  return (
    <section
      aria-labelledby="saved-files-heading"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-8 space-y-6 transition-colors"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2
            id="saved-files-heading"
            className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white"
          >
            ឯកសារដែលបានរក្សាទុកលើវេបសាយ
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
            ទិន្នន័យរក្សាទុកដាច់ដោយឡែកតាមឧបករណ៍នេះ · {records.length} ឯកសារ ·{' '}
            {formatBytes(totalStorageUsed)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenNewWorkModal && (
            <button
              type="button"
              onClick={onOpenNewWorkModal}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>បង្កើត ការងារថ្មី</span>
            </button>
          )}
          {records.length > 0 && (
            !confirmClearAll ? (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="min-h-[40px] px-3.5 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                <span>លុបទាំងអស់</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onClearAll();
                    setConfirmClearAll(false);
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap"
                >
                  បញ្ជាក់លុប
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold whitespace-nowrap"
                >
                  បោះបង់
                </button>
              </div>
            )
          )}
        </div>
      </div>

      {/* Filter Bar */}
      {records.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              { id: 'all', label: 'ទាំងអស់' },
              { id: 'img2pdf', label: 'រូបភាព ➔ PDF' },
              { id: 'pdf2img', label: 'PDF ➔ រូបភាព' },
              { id: 'merge', label: 'ផ្តុំ PDF' },
              { id: 'compress', label: 'បង្រួម PDF' },
            ] as const
          ).map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 dark:bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}

      {isLoading && (
        <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-sm font-medium text-slate-500 dark:text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400" />
          <span>សូមរង់ចាំបន្តិច... កំពុងផ្ទុកឯកសារដែលបានរក្សាទុក</span>
        </div>
      )}

      {!isLoading && records.length === 0 && (
        <div className="border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/30 rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <FolderOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              មិនទាន់មានឯកសាររក្សាទុកទេ
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              រាល់ឯកសារដែលអ្នកបានបង្កើត បំប្លែង ឬបង្រួមរួច នឹងត្រូវរក្សាទុកនៅទីនេះដោយស្វ័យប្រវត្តិ (ដាច់ដោយឡែកតាមឧបករណ៍នីមួយៗ) ដើម្បីងាយស្រួលពិនិត្យ ចែករំលែក ឬទាញយកពេលក្រោយ។
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onSwitchTab('img2pdf')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold"
            >
              រូបភាព ➔ PDF
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('pdf2img')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold"
            >
              PDF ➔ រូបភាព
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('merge')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold"
            >
              ផ្តុំ PDF ច្រើន
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('compress')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold"
            >
              បង្រួម PDF
            </button>
          </div>
        </div>
      )}

      {!isLoading && filteredRecords.length > 0 && (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredRecords.map((record) => {
            const isPdf = record.mimeType === 'application/pdf';
            return (
              <div
                key={record.id}
                className="p-4 bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 shrink-0 rounded-lg flex items-center justify-center ${
                      isPdf
                        ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                        : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                    }`}
                  >
                    {isPdf ? (
                      <FileText className="w-5 h-5" />
                    ) : record.extraImages?.length ? (
                      <FileImage className="w-5 h-5" />
                    ) : (
                      <FileArchive className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
                      {record.fileName}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {SOURCE_LABELS[record.source]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{record.pageCount} ទំព័រ</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(record.size)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimestamp(record.createdAt)}</span>
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2 shrink-0">
                  {(isPdf || (record.extraImages && record.extraImages.length > 0)) && (
                    <button
                      type="button"
                      onClick={() => handleOpenPreview(record)}
                      className="min-h-[40px] px-3.5 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Eye className="w-4 h-4" />
                      <span>ពិនិត្យពេញ</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleShareRecord(record)}
                    className="min-h-[40px] px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>ចែករំលែក</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      triggerFileDownload(record.blob, record.fileName, record.mimeType)
                    }
                    className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>ទាញយក</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteRecord(record.id)}
                    className="min-h-[40px] px-3.5 py-2 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>លុបចេញ</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Suspense fallback={<LoadingFallbackModal />}>
      {previewPdfRecord && (
        <PdfPreviewModal
          pdfSource={previewPdfRecord.bytes}
          fileName={previewPdfRecord.record.fileName}
          fileSize={previewPdfRecord.record.size}
          onShare={() => handleShareRecord(previewPdfRecord.record)}
          onDownload={() =>
            triggerFileDownload(
              previewPdfRecord.record.blob,
              previewPdfRecord.record.fileName,
              previewPdfRecord.record.mimeType
            )
          }
          onUpdatePdf={async (nextBytes, nextPageCount) => {
            const pdfBlob = new Blob([new Uint8Array(nextBytes)], { type: 'application/pdf' });
            const updatedRecord: SavedFileRecord = {
              ...previewPdfRecord.record,
              size: nextBytes.byteLength,
              pageCount: nextPageCount,
              blob: pdfBlob,
            };
            await onSaveRecord(updatedRecord);
            setPreviewPdfRecord({
              record: updatedRecord,
              bytes: nextBytes,
            });
          }}
          onNotify={onNotify}
          onClose={() => setPreviewPdfRecord(null)}
        />
      )}

      {previewGallery && (
        <FullscreenPreviewModal
          items={previewGallery.items}
          currentIndex={previewGallery.index}
          onChangeIndex={(idx) =>
            setPreviewGallery((prev) => (prev ? { ...prev, index: idx } : null))
          }
          onClose={closeGallery}
          onShare={async (idx) => {
            const imgEntry = previewGallery.record.extraImages?.[idx];
            if (!imgEntry) return;
            const file = buildFileFromData(imgEntry.blob, imgEntry.fileName, imgEntry.mimeType);
            const res = await shareFilesNative(
              { files: [file], title: imgEntry.fileName },
              onNotify
            );
            if (res === 'unsupported') {
              setSharePayload({ files: [file], title: imgEntry.fileName });
            }
          }}
          onDownload={(idx) => {
            const imgEntry = previewGallery.record.extraImages?.[idx];
            if (!imgEntry) return;
            triggerFileDownload(imgEntry.blob, imgEntry.fileName, imgEntry.mimeType);
          }}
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
