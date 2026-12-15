/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ComponentType, lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { FileImage, FolderCheck, Images, Layers, Loader2, Minimize2, Moon, Sun } from 'lucide-react';
import { ImageToPdfTab } from './components/ImageToPdfTab';
import { LoadingFallbackModal } from './components/LoadingFallbackModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ToastContainer } from './components/ToastContainer';
import { NewWorkAction, SavedFileRecord, TabId, ToastItem, ToastType } from './types';
import { preloadPdfEngines } from './utils/pdfUtils';
import {
  clearAllSavedFileRecords,
  deleteSavedFileRecord,
  getAllSavedFiles,
  saveFileRecord,
} from './utils/storageDb';

function lazyWithRetry<P extends object>(
  importer: () => Promise<{ default: ComponentType<P> }>
) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstErr) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        return await importer();
      } catch {
        throw firstErr;
      }
    }
  });
}

const loadPdfToImageTab = () =>
  import('./components/PdfToImageTab').then((m) => ({ default: m.PdfToImageTab }));
const loadMergePdfTab = () =>
  import('./components/MergePdfTab').then((m) => ({ default: m.MergePdfTab }));
const loadCompressPdfTab = () =>
  import('./components/CompressPdfTab').then((m) => ({ default: m.CompressPdfTab }));
const loadSavedFilesTab = () =>
  import('./components/SavedFilesTab').then((m) => ({ default: m.SavedFilesTab }));
const loadNewWorkModal = () =>
  import('./components/NewWorkModal').then((m) => ({ default: m.NewWorkModal }));

const PdfToImageTab = lazyWithRetry(loadPdfToImageTab);
const MergePdfTab = lazyWithRetry(loadMergePdfTab);
const CompressPdfTab = lazyWithRetry(loadCompressPdfTab);
const SavedFilesTab = lazyWithRetry(loadSavedFilesTab);
const NewWorkModal = lazyWithRetry(loadNewWorkModal);

const NAV_TABS: Array<{ id: TabId; desktopLabel: string; mobileLabel: string }> = [
  { id: 'img2pdf', desktopLabel: 'រូបភាព ➔ PDF', mobileLabel: 'រូប ➔ PDF' },
  { id: 'pdf2img', desktopLabel: 'PDF ➔ រូបភាព', mobileLabel: 'PDF ➔ រូប' },
  { id: 'merge', desktopLabel: 'ផ្តុំ PDF', mobileLabel: 'ផ្តុំ PDF' },
  { id: 'compress', desktopLabel: 'បង្រួម PDF', mobileLabel: 'បង្រួម PDF' },
  { id: 'saved', desktopLabel: 'រក្សាទុក', mobileLabel: 'រក្សាទុក' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('img2pdf');
  const [visitedTabs, setVisitedTabs] = useState<Set<TabId>>(() => new Set(['img2pdf']));
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [savedFiles, setSavedFiles] = useState<SavedFileRecord[]>([]);
  const [isLoadingSaved, setIsLoadingSaved] = useState<boolean>(true);
  const [showNewWorkModal, setShowNewWorkModal] = useState<boolean>(false);
  const [img2pdfSignal, setImg2pdfSignal] = useState<{
    nonce: number;
    mode: 'reset' | 'scan' | 'blank';
  }>({ nonce: 0, mode: 'reset' });
  const [pdf2imgResetNonce, setPdf2imgResetNonce] = useState<number>(0);
  const [mergeResetNonce, setMergeResetNonce] = useState<number>(0);
  const [compressResetNonce, setCompressResetNonce] = useState<number>(0);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('pdf_studio_theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage restriction
    }
  }, [isDark]);

  // Quietly warm up heavy PDF engines and tab modules in the background after first paint
  useEffect(() => {
    const warmAll = () => {
      preloadPdfEngines();
      void loadPdfToImageTab();
      void loadMergePdfTab();
      void loadCompressPdfTab();
      void loadSavedFilesTab();
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(warmAll, { timeout: 2500 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warmAll, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let active = true;
    getAllSavedFiles()
      .then((records) => {
        if (active) setSavedFiles(records);
      })
      .finally(() => {
        if (active) setIsLoadingSaved(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleNotify = useCallback((message: string, type: ToastType = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3500);
  }, []);

  const handleDismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleSaveRecord = useCallback(async (record: SavedFileRecord) => {
    try {
      await saveFileRecord(record);
      setSavedFiles((prev) => {
        const filtered = prev.filter((item) => item.id !== record.id);
        return [record, ...filtered];
      });
    } catch (error) {
      console.error('Failed to save record in IndexedDB:', error);
    }
  }, []);

  const handleDeleteSavedRecord = useCallback(
    async (id: string) => {
      try {
        await deleteSavedFileRecord(id);
        setSavedFiles((prev) => prev.filter((item) => item.id !== id));
        handleNotify('បានលុបឯកសារចេញរួចរាល់!', 'info');
      } catch (error) {
        console.error('Failed to delete saved record:', error);
        handleNotify('មានបញ្ហាក្នុងការលុបឯកសារ!', 'error');
      }
    },
    [handleNotify]
  );

  const handleClearAllSaved = useCallback(async () => {
    try {
      await clearAllSavedFileRecords();
      setSavedFiles([]);
      handleNotify('បានសម្អាតឯកសាររក្សាទុកទាំងអស់!', 'info');
    } catch (error) {
      console.error('Failed to clear saved records:', error);
      handleNotify('មានបញ្ហាក្នុងការសម្អាតឯកសារ!', 'error');
    }
  }, [handleNotify]);

  const markVisited = useCallback((tabId: TabId) => {
    setVisitedTabs((prev) => {
      if (prev.has(tabId)) return prev;
      const next = new Set(prev);
      next.add(tabId);
      return next;
    });
  }, []);

  const handleSwitchTab = (tabId: TabId) => {
    markVisited(tabId);
    setActiveTab(tabId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectNewWork = useCallback(
    (action: NewWorkAction) => {
      setShowNewWorkModal(false);
      if (action === 'img2pdf') {
        setImg2pdfSignal((prev) => ({ nonce: prev.nonce + 1, mode: 'reset' }));
        markVisited('img2pdf');
        setActiveTab('img2pdf');
        handleNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
      } else if (action === 'scan') {
        setImg2pdfSignal((prev) => ({ nonce: prev.nonce + 1, mode: 'scan' }));
        markVisited('img2pdf');
        setActiveTab('img2pdf');
      } else if (action === 'blank-page') {
        setImg2pdfSignal((prev) => ({ nonce: prev.nonce + 1, mode: 'blank' }));
        markVisited('img2pdf');
        setActiveTab('img2pdf');
      } else if (action === 'pdf2img') {
        setPdf2imgResetNonce((n) => n + 1);
        markVisited('pdf2img');
        setActiveTab('pdf2img');
        handleNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
      } else if (action === 'merge') {
        setMergeResetNonce((n) => n + 1);
        markVisited('merge');
        setActiveTab('merge');
        handleNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
      } else if (action === 'compress') {
        setCompressResetNonce((n) => n + 1);
        markVisited('compress');
        setActiveTab('compress');
        handleNotify('បានចាប់ផ្តើមការងារថ្មី (ឯកសារមុននៅរក្សាទុកដដែល)!', 'info');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [handleNotify, markVisited]
  );

  const renderTabIcon = (tabId: TabId, className: string) => {
    if (tabId === 'img2pdf') return <Images className={className} />;
    if (tabId === 'pdf2img') return <FileImage className={className} />;
    if (tabId === 'merge') return <Layers className={className} />;
    if (tabId === 'compress') return <Minimize2 className={className} />;
    return <FolderCheck className={className} />;
  };

  const savedPdfRecords = savedFiles.filter((r) => r.mimeType === 'application/pdf');

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 pb-20 md:pb-0 transition-colors duration-150">
      {/* Top Bar Contract: Brand — Workspace Navigation — Night Mode Toggle */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-12 sm:h-16 flex items-center justify-between gap-4 sm:gap-6">
          {/* Zone 1: Brand Logo & Wordmark */}
          <span className="inline-flex items-center gap-2.5 text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            <img
              src="./icon.svg"
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg shrink-0"
            />
            <span>PDF &amp; Image Studio</span>
          </span>

          {/* Zone 2: Desktop Segmented Navigation */}
          <nav
            aria-label="មុខងារបំប្លែងឯកសារ"
            className="hidden md:flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-xl border border-slate-200/60 dark:border-slate-700/60"
          >
            {NAV_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSwitchTab(tab.id)}
                  className={`min-h-[36px] px-2.5 lg:px-3.5 py-1.5 rounded-lg text-xs lg:text-sm font-semibold transition-all duration-150 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    isActive
                      ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {renderTabIcon(tab.id, 'w-4 h-4 shrink-0')}
                  <span>
                    {tab.desktopLabel}
                    {tab.id === 'saved' && savedFiles.length > 0 ? ` (${savedFiles.length})` : ''}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Night Mode Toggle */}
          <button
            type="button"
            onClick={() => setIsDark((prev) => !prev)}
            aria-label={isDark ? 'ប្តូរទៅរបៀបថ្ងៃ' : 'ប្តូរទៅរបៀបយប់ (Night Mode)'}
            className="min-h-[36px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {isDark ? (
              <>
                <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                <span>របៀបថ្ងៃ</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-slate-600 shrink-0" />
                <span>Night Mode</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-8">
        <PWAInstallButton />
        <Suspense
          fallback={
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 flex flex-col items-center justify-center gap-2.5 text-sm font-medium text-slate-600 dark:text-slate-300">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              <span>សូមរង់ចាំបន្តិច...</span>
            </div>
          }
        >
          <div className={activeTab === 'img2pdf' ? 'block' : 'hidden'}>
            <ImageToPdfTab
              workSignal={img2pdfSignal}
              onOpenNewWorkModal={() => setShowNewWorkModal(true)}
              onNotify={handleNotify}
              onSaveRecord={handleSaveRecord}
              onDeleteSavedRecord={handleDeleteSavedRecord}
            />
          </div>
          {visitedTabs.has('pdf2img') && (
            <div className={activeTab === 'pdf2img' ? 'block' : 'hidden'}>
              <PdfToImageTab
                resetNonce={pdf2imgResetNonce}
                onOpenNewWorkModal={() => setShowNewWorkModal(true)}
                onNotify={handleNotify}
                onSaveRecord={handleSaveRecord}
                onDeleteSavedRecord={handleDeleteSavedRecord}
              />
            </div>
          )}
          {visitedTabs.has('merge') && (
            <div className={activeTab === 'merge' ? 'block' : 'hidden'}>
              <MergePdfTab
                resetNonce={mergeResetNonce}
                savedPdfRecords={savedPdfRecords}
                onOpenNewWorkModal={() => setShowNewWorkModal(true)}
                onNotify={handleNotify}
                onSaveRecord={handleSaveRecord}
                onDeleteSavedRecord={handleDeleteSavedRecord}
              />
            </div>
          )}
          {visitedTabs.has('compress') && (
            <div className={activeTab === 'compress' ? 'block' : 'hidden'}>
              <CompressPdfTab
                resetNonce={compressResetNonce}
                onOpenNewWorkModal={() => setShowNewWorkModal(true)}
                onNotify={handleNotify}
                onSaveRecord={handleSaveRecord}
                onDeleteSavedRecord={handleDeleteSavedRecord}
              />
            </div>
          )}
          {visitedTabs.has('saved') && (
            <div className={activeTab === 'saved' ? 'block' : 'hidden'}>
              <SavedFilesTab
                records={savedFiles}
                isLoading={isLoadingSaved}
                onOpenNewWorkModal={() => setShowNewWorkModal(true)}
                onSaveRecord={handleSaveRecord}
                onDeleteRecord={handleDeleteSavedRecord}
                onClearAll={handleClearAllSaved}
                onSwitchTab={handleSwitchTab}
                onNotify={handleNotify}
              />
            </div>
          )}
        </Suspense>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="មុខងារលើទូរស័ព្ទ"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-14">
          {NAV_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSwitchTab(tab.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  isActive
                    ? 'text-blue-600 dark:text-blue-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400 font-medium'
                }`}
              >
                {renderTabIcon(tab.id, 'w-4 h-4')}
                <span className="text-[10px] leading-none">
                  {tab.mobileLabel}
                  {tab.id === 'saved' && savedFiles.length > 0 ? ` (${savedFiles.length})` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Quiet Device-Isolation Footer */}
      <footer className="hidden md:block border-t border-slate-200/80 dark:border-slate-800 bg-white/60 dark:bg-slate-900/60 py-5 mt-auto">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <p>
            ឯកសារ និងទិន្នន័យទាំងអស់ដំណើរការ និងរក្សាទុកដាច់ដោយឡែកតាមឧបករណ៍នីមួយៗ (Local Only)។
          </p>
          <p className="tabular-nums">សុវត្ថិភាព ១០០% · គ្មានការបញ្ជូនទៅ Server ខាងក្រៅ</p>
        </div>
      </footer>

      {showNewWorkModal && (
        <Suspense fallback={<LoadingFallbackModal />}>
          <NewWorkModal
            onSelectWork={handleSelectNewWork}
            onClose={() => setShowNewWorkModal(false)}
          />
        </Suspense>
      )}

      <ToastContainer toasts={toasts} onDismiss={handleDismissToast} />
    </div>
  );
}
