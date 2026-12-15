import { Loader2 } from 'lucide-react';

interface LoadingFallbackModalProps {
  message?: string;
}

export function LoadingFallbackModal({
  message = 'សូមរង់ចាំបន្តិច...',
}: LoadingFallbackModalProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-6 py-5 shadow-xl flex items-center gap-3 text-slate-800 dark:text-slate-100">
        <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
        <span className="text-sm font-semibold">{message}</span>
      </div>
    </div>
  );
}
