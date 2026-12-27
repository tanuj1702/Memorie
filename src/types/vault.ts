export type FileKind = 'image' | 'video' | 'text' | 'other';

export type FilterKind = 'all' | 'image' | 'video' | 'text';

export type ViewMode = 'grid' | 'list';

export type SortKey = 'name' | 'date' | 'size' | 'kind';

export type SortDir = 'asc' | 'desc';

export type ShareScope = 'current' | 'selected' | 'all';

export interface VaultFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface VaultFile {
  id: string;
  name: string;
  folderId: string | null;
  kind: FileKind;
  mimeType: string;
  size: number;
  blob: Blob;
  thumbnailBlob?: Blob;
  textPreview?: string;
  createdAt: number;
  updatedAt: number;
}

export interface StorageEstimateInfo {
  usedBytes: number;
  quotaBytes: number;
  persisted: boolean;
}

export interface ShareExportOptions {
  title: string;
  note: string;
  includeDownloadButtons: boolean;
  includeFolderTree: boolean;
}

export interface BackupPayload {
  format: 'memories-backup' | 'foliovault-backup';
  version: 1;
  exportedAt: number;
  title: string;
  folders: Array<{
    id: string;
    name: string;
    parentId: string | null;
    createdAt: number;
    updatedAt: number;
  }>;
  files: Array<{
    id: string;
    name: string;
    folderId: string | null;
    kind: FileKind;
    mimeType: string;
    size: number;
    dataUrl: string;
    textPreview?: string;
    createdAt: number;
    updatedAt: number;
  }>;
}

export type AuthKdf = 'subtle-pbkdf2' | 'js-pbkdf2';

export type AutoLockMinutes = 0 | 5 | 15 | 30;

export interface LocalAuthRecord {
  id: 'primary';
  loginId: string;
  loginIdKey: string;
  saltHex: string;
  hashHex: string;
  kdf: AuthKdf;
  iterations: number;
  autoLockMinutes: AutoLockMinutes;
  failedAttempts: number;
  lockedUntil: number;
  createdAt: number;
  updatedAt: number;
}

export interface AuthPublicProfile {
  loginId: string;
  autoLockMinutes: AutoLockMinutes;
  createdAt: number;
  updatedAt: number;
}

