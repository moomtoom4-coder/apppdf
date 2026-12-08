import React, { useState } from 'react';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  if (isInstalled || dismissed) {
    return null;
  }

  if (!isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      <div className="mb-4 sm:mb-5 flex items-center justify-between gap-3 rounded-2xl border border-blue-200/80 dark:border-blue-800/60 bg-white dark:bg-slate-900 px-3.5 py-2.5 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="./icon-192.png"
            alt="PDF & Image Studio"
            className="w-10 h-10 rounded-xl shrink-0 border border-slate-200/70 dark:border-slate-700"
          />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              ដំឡើង PDF &amp; Image Studio
            </p>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
              {isInstallable
                ? 'បន្ថែមកម្មវិធីលើអេក្រង់ដើម ដើម្បីប្រើប្រាស់បានរហ័ស និង Offline'
                : 'បន្ថែមទៅកាន់អេក្រង់ដើមលើ iPhone / iPad'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={isInstallable ? install : () => setShowIOSGuide(true)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isInstallable ? 'ដំឡើង' : 'របៀបដំឡើង'}</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="បិទ"
            className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="./icon-192.png"
                  alt=""
                  aria-hidden="true"
                  className="w-9 h-9 rounded-xl"
                />
                <h3
                  id="ios-install-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  ដំឡើងលើ iPhone / iPad
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="បិទ"
                className="min-h-[36px] min-w-[36px] rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 font-bold text-xs flex items-center justify-center shrink-0 tabular-nums">
                  1
                </span>
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span>ចុចប៊ូតុង</span>
                  <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                    <Share className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Share
                  </strong>
                  <span>នៅរបារខាងក្រោមនៃ Safari</span>
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 font-bold text-xs flex items-center justify-center shrink-0 tabular-nums">
                  2
                </span>
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span>រំកិលចុះក្រោម រួចចុច</span>
                  <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                    <PlusSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Add to Home Screen
                  </strong>
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
            >
              យល់ព្រម
            </button>
          </div>
        </div>
      )}
    </>
  );
};
