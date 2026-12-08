import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { ToastItem } from '../types';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  const styleMap = {
    info: {
      container: 'bg-slate-900 dark:bg-slate-800 text-white border-slate-800 dark:border-slate-700',
      icon: <Info className="w-4 h-4 text-blue-400 shrink-0" />,
    },
    success: {
      container: 'bg-emerald-700 dark:bg-emerald-800 text-white border-emerald-600 dark:border-emerald-700',
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />,
    },
    error: {
      container: 'bg-rose-700 dark:bg-rose-800 text-white border-rose-600 dark:border-rose-700',
      icon: <AlertCircle className="w-4 h-4 text-rose-200 shrink-0" />,
    },
    warning: {
      container: 'bg-amber-600 dark:bg-amber-700 text-white border-amber-500 dark:border-amber-600',
      icon: <AlertTriangle className="w-4 h-4 text-amber-100 shrink-0" />,
    },
  };

  return (
    <div
      aria-live="polite"
      className="fixed top-14 sm:top-auto sm:bottom-5 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-5 z-50 flex flex-col gap-2 max-w-[92vw] sm:max-w-sm w-full pointer-events-none"
    >
      {toasts.map((toast) => {
        const current = styleMap[toast.type];
        return (
          <div
            key={toast.id}
            className={`${current.container} border px-4 py-3 rounded-xl shadow-lg flex items-center gap-3 text-sm font-medium pointer-events-auto`}
          >
            {current.icon}
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="បិទសារជូនដំណឹង"
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
