import React, { useRef, useState } from 'react';

interface DropZoneProps {
  accept?: string;
  multiple?: boolean;
  onFilesSelected: (files: FileList) => void;
  title: string;
  subtitle: string;
  accentColor?: 'blue' | 'indigo' | 'emerald' | 'teal';
  icon: React.ReactNode;
}

export function DropZone({
  accept,
  multiple = false,
  onFilesSelected,
  title,
  subtitle,
  accentColor = 'blue',
  icon,
}: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const accentClasses = {
    blue: {
      hover:
        'hover:border-blue-500 dark:hover:border-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-950/25',
      active: 'border-blue-600 dark:border-blue-400 bg-blue-50/70 dark:bg-blue-950/40',
      iconBg: 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400',
    },
    indigo: {
      hover:
        'hover:border-indigo-500 dark:hover:border-indigo-400 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/25',
      active: 'border-indigo-600 dark:border-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40',
      iconBg: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400',
    },
    emerald: {
      hover:
        'hover:border-emerald-500 dark:hover:border-emerald-400 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/25',
      active: 'border-emerald-600 dark:border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40',
      iconBg: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400',
    },
    teal: {
      hover:
        'hover:border-teal-500 dark:hover:border-teal-400 hover:bg-teal-50/40 dark:hover:bg-teal-950/25',
      active: 'border-teal-600 dark:border-teal-400 bg-teal-50/70 dark:bg-teal-950/40',
      iconBg: 'bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400',
    },
  }[accentColor];

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesSelected(e.dataTransfer.files);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onFilesSelected(e.target.files);
    }
    e.target.value = '';
  };

  const triggerPicker = () => {
    inputRef.current?.click();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerPicker();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={triggerPicker}
      onKeyDown={handleKeyDown}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`border border-dashed rounded-2xl p-6 sm:p-10 text-center cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 bg-slate-50/60 dark:bg-slate-800/30 ${
        isDragging
          ? accentClasses.active
          : `border-slate-300 dark:border-slate-700 ${accentClasses.hover}`
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept || undefined}
        multiple={multiple}
        onChange={handleChange}
        className="hidden"
      />
      <div
        className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl ${accentClasses.iconBg} flex items-center justify-center mx-auto mb-3.5`}
      >
        {icon}
      </div>
      <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">
        {title}
      </p>
      <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
    </div>
  );
}
