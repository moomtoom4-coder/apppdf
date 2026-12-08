export type TabId = 'img2pdf' | 'pdf2img' | 'compress' | 'saved';

export type ToastType = 'info' | 'success' | 'error' | 'warning';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

export interface SelectedImageItem {
  id: string;
  file: File;
  url: string;
  name: string;
  size: number;
}

export type PageSizeOption = 'fit' | 'a4' | 'a4-landscape' | 'letter';

export interface RenderedPageItem {
  pageNum: number;
  blob: Blob;
  url: string;
  fileName: string;
  size: number;
}

export type CompressLevel = 'low' | 'medium' | 'high';

export interface CompressionResult {
  savedId?: string;
  bytes: Uint8Array;
  oldSize: number;
  newSize: number;
  savedPercent: number;
  outName: string;
}

export interface GeneratedPdfResult {
  savedId?: string;
  bytes: Uint8Array;
  fileName: string;
  size: number;
  pageCount: number;
}

export type SavedFileSource = 'img2pdf' | 'pdf2img' | 'compress';

export interface SavedImageEntry {
  fileName: string;
  mimeType: string;
  size: number;
  blob: Blob;
}

export interface SavedFileRecord {
  id: string;
  source: SavedFileSource;
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  pageCount: number;
  createdAt: number;
  blob: Blob;
  extraImages?: SavedImageEntry[];
}
