import { Download, ExternalLink, FileText, Mail, MessageCircle, Send, Share2, X } from 'lucide-react';
import { ToastType } from '../types';
import { formatBytes } from '../utils/pdfUtils';
import { canShareFilesWithOS, downloadShareFile, shareFilesNative } from '../utils/shareUtils';

interface ShareSheetModalProps {
  files: File[];
  title: string;
  onClose: () => void;
  onNotify: (message: string, type?: ToastType) => void;
}

export function ShareSheetModal({ files, title, onClose, onNotify }: ShareSheetModalProps) {
  if (files.length === 0) return null;

  const totalSize = files.reduce((acc, file) => acc + file.size, 0);
  const primaryFile = files[0];
  const systemShareSupported = canShareFilesWithOS(files);

  const handleSystemShare = async () => {
    const status = await shareFilesNative(
      {
        files,
        title,
        text: `${title} (${files.length} ឯកសារ)`,
      },
      onNotify
    );
    if (status === 'shared') {
      onClose();
    } else if (status === 'unsupported') {
      onNotify('កម្មវិធីរុករកនេះមិនគាំទ្រការផ្ញើឯកសារផ្ទាល់ទេ សូមទាញយកឯកសារជាមុនសិន។', 'warning');
    }
  };

  const handleDownloadAll = () => {
    files.forEach((file) => downloadShareFile(file));
    onNotify('កំពុងទាញយកឯកសារទុកក្នុងឧបករណ៍...', 'success');
  };

  const handlePrepareForExternalApp = (appName: string) => {
    files.forEach((file) => downloadShareFile(file));
    onNotify(`បានទាញយកឯកសាររួចរាល់ — សូមជ្រើសរើសឯកសារនេះក្នុង ${appName}`, 'info');
  };

  const encodedSummary = encodeURIComponent(
    `${title} — ${primaryFile.name} (${formatBytes(totalSize)})`
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-sheet-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h3 id="share-sheet-title" className="text-base font-bold text-slate-900 dark:text-white truncate">
              ចែករំលែក ឬ ទាញយកឯកសារ
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate">
              {files.length === 1 ? primaryFile.name : `${files.length} ឯកសារ`} · {formatBytes(totalSize)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="បិទផ្ទាំងចែករំលែក"
            className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {systemShareSupported && (
            <button
              type="button"
              onClick={handleSystemShare}
              className="w-full min-h-[48px] px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>ចែករំលែកផ្ទាល់ (Telegram, កម្មវិធីផ្សេងៗ)</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadAll}
            className={`w-full min-h-[48px] px-4 py-3 text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors ${
              systemShareSupported
                ? 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            <Download className="w-4 h-4" />
            <span>ទាញយកទុកក្នុងឧបករណ៍</span>
          </button>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-3">
              ផ្ញើទៅបណ្តាញសង្គម និងកម្មវិធីផ្សេងៗ (ទាញយកស្វ័យប្រវត្តិរួចបើកកម្មវិធី)៖
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <a
                href="https://t.me/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handlePrepareForExternalApp('Telegram')}
                className="min-h-[44px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-sky-400 dark:hover:border-sky-500 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Send className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>Telegram</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </a>

              <a
                href={`https://wa.me/?text=${encodedSummary}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handlePrepareForExternalApp('WhatsApp')}
                className="min-h-[44px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>WhatsApp</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </a>

              <a
                href="https://www.messenger.com/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handlePrepareForExternalApp('Messenger')}
                className="min-h-[44px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>Messenger</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </a>

              <a
                href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodedSummary}`}
                onClick={() => handlePrepareForExternalApp('Email')}
                className="min-h-[44px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Mail className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
                  <span>Email</span>
                </span>
                <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
