import { useEffect } from 'react';
import {
  FileImage,
  FilePlus2,
  FileSpreadsheet,
  Images,
  Layers,
  Minimize2,
  ScanLine,
  X,
} from 'lucide-react';
import { NewWorkAction } from '../types';

interface NewWorkModalProps {
  onSelectWork: (action: NewWorkAction) => void;
  onClose: () => void;
}

const WORK_OPTIONS: Array<{
  action: NewWorkAction;
  title: string;
  description: string;
  accentClass: string;
  icon: typeof Images;
}> = [
  {
    action: 'img2pdf',
    title: 'បង្កើត PDF ពីរូបភាពថ្មី',
    description: 'សម្អាតផ្ទាំងការងារ និងជ្រើសរូបភាពថ្មីបង្កើតជាឯកសារ PDF',
    accentClass: 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400',
    icon: Images,
  },
  {
    action: 'scan',
    title: 'ស្កែនឯកសារថ្មី (Scan Camera)',
    description: 'បើកកាមេរ៉ាស្កែន តម្រង់ជ្រុងក្រដាស និងជ្រើសពណ៌ច្បាស់ភ្លាមៗ',
    accentClass: 'bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400',
    icon: ScanLine,
  },
  {
    action: 'blank-page',
    title: 'បង្កើតក្រដាសទទេថ្មី (A4)',
    description: 'បង្កើតទំព័រសថ្មីទំហំ A4 ដើម្បីគូសហាយឡាយ ឬរក្សាទុកជា PDF',
    accentClass: 'bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400',
    icon: FileSpreadsheet,
  },
  {
    action: 'pdf2img',
    title: 'បំប្លែង PDF ទៅរូបភាពថ្មី',
    description: 'ចាប់ផ្តើមបំប្លែងឯកសារ PDF ថ្មីទៅជារូបភាព JPG ឬ PNG',
    accentClass: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400',
    icon: FileImage,
  },
  {
    action: 'merge',
    title: 'ផ្តុំឯកសារ PDF ច្រើនបញ្ចូលគ្នា',
    description: 'ជ្រើសរើស PDF ច្រើន តម្រៀបលំដាប់ ឬជ្រើសទំព័រ រួចផ្តុំជា PDF តែមួយ',
    accentClass: 'bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400',
    icon: Layers,
  },
  {
    action: 'compress',
    title: 'បង្រួមទំហំ PDF ថ្មី',
    description: 'ចាប់ផ្តើមបង្រួមទំហំឯកសារ PDF ថ្មីឲ្យតូច និងច្បាស់',
    accentClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400',
    icon: Minimize2,
  },
];

export function NewWorkModal({ onSelectWork, onClose }: NewWorkModalProps) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="បង្កើត ការងារថ្មី"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden pb-safe"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <FilePlus2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                បង្កើត ការងារថ្មី
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                ឯកសារមុនៗនៅតែរក្សាទុកក្នុង «ឯកសាររក្សាទុក» ដដែល
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="បិទ"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2.5 max-h-[75vh] overflow-y-auto">
          {WORK_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            return (
              <button
                key={opt.action}
                type="button"
                onClick={() => onSelectWork(opt.action)}
                className="w-full min-h-[60px] text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:border-blue-300 dark:hover:border-blue-700 transition-colors flex items-center gap-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${opt.accentClass}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {opt.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mt-0.5">
                    {opt.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
