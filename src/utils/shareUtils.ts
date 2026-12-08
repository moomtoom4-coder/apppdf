import { ToastType } from '../types';
import { triggerFileDownload } from './pdfUtils';

export interface SharePayload {
  files: File[];
  title: string;
  text?: string;
}

export function canShareFilesWithOS(files: File[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare === 'function') {
    try {
      return navigator.canShare({ files });
    } catch {
      return false;
    }
  }
  return true;
}

export async function shareFilesNative(
  payload: SharePayload,
  onNotify: (msg: string, type?: ToastType) => void
): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!canShareFilesWithOS(payload.files)) {
    return 'unsupported';
  }

  try {
    await navigator.share({
      files: payload.files,
      title: payload.title,
      text: payload.text,
    });
    onNotify('បានបើកផ្ទាំងចែករំលែកដោយជោគជ័យ!', 'success');
    return 'shared';
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return 'cancelled';
    }
    console.error('Native share failed:', error);
    return 'unsupported';
  }
}

export function buildFileFromData(
  data: Uint8Array | Blob,
  fileName: string,
  mimeType: string
): File {
  if (data instanceof Blob) {
    return new File([data], fileName, { type: mimeType || data.type });
  }
  return new File([new Uint8Array(data)], fileName, { type: mimeType });
}

export function downloadShareFile(file: File): void {
  triggerFileDownload(file, file.name, file.type);
}
