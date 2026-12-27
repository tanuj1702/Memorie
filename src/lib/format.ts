import type { FileKind, VaultFile, VaultFolder } from '../types/vault';

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

export function formatShortDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: new Date(timestamp).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString().slice(0, 10);
  }
}

export function formatFileKind(kind: FileKind): string {
  switch (kind) {
    case 'image':
      return 'Photo';
    case 'video':
      return 'Video';
    case 'text':
      return 'Text';
    default:
      return 'File';
  }
}

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'avif', 'heic', 'heif']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv', 'avi', 'mkv', '3gp']);
const TEXT_EXTS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'json',
  'log',
  'xml',
  'html',
  'htm',
  'css',
  'js',
  'ts',
  'tsx',
  'jsx',
  'ini',
  'yaml',
  'yml',
  'rtf',
]);

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function detectFileKind(mimeType: string, filename: string): FileKind {
  const lowerMime = (mimeType || '').toLowerCase();
  const ext = getExtension(filename);

  if (lowerMime.startsWith('image/') || IMAGE_EXTS.has(ext)) return 'image';
  if (lowerMime.startsWith('video/') || VIDEO_EXTS.has(ext)) return 'video';
  if (
    lowerMime.startsWith('text/') ||
    lowerMime === 'application/json' ||
    lowerMime === 'application/xml' ||
    lowerMime === 'application/javascript' ||
    TEXT_EXTS.has(ext)
  ) {
    return 'text';
  }
  return 'other';
}

export function inferMimeType(file: File, kind: FileKind): string {
  if (file.type && file.type.trim().length > 0) return file.type;
  const ext = getExtension(file.name);
  if (kind === 'image') {
    if (ext === 'png') return 'image/png';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'svg') return 'image/svg+xml';
    return 'image/jpeg';
  }
  if (kind === 'video') {
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mov') return 'video/quicktime';
    if (ext === 'ogv') return 'video/ogg';
    return 'video/mp4';
  }
  if (kind === 'text') {
    if (ext === 'json') return 'application/json';
    if (ext === 'csv') return 'text/csv';
    if (ext === 'md' || ext === 'markdown') return 'text/markdown';
    return 'text/plain';
  }
  return 'application/octet-stream';
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'untitled';
}

export function sanitizeSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'memories-share'
  );
}

export function getFolderBreadcrumbs(
  folders: VaultFolder[],
  currentFolderId: string | null
): VaultFolder[] {
  if (!currentFolderId) return [];
  const map = new Map<string, VaultFolder>();
  for (const f of folders) map.set(f.id, f);

  const trail: VaultFolder[] = [];
  let cursor: string | null = currentFolderId;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const folder = map.get(cursor);
    if (!folder) break;
    trail.unshift(folder);
    cursor = folder.parentId;
  }
  return trail;
}

export function getDescendantFolderIds(
  folders: VaultFolder[],
  rootFolderId: string
): Set<string> {
  const result = new Set<string>([rootFolderId]);
  let added = true;
  while (added) {
    added = false;
    for (const folder of folders) {
      if (folder.parentId && result.has(folder.parentId) && !result.has(folder.id)) {
        result.add(folder.id);
        added = true;
      }
    }
  }
  return result;
}

export function getFolderStats(
  folderId: string,
  folders: VaultFolder[],
  files: VaultFile[]
): { fileCount: number; subfolderCount: number; totalSize: number } {
  const descendants = getDescendantFolderIds(folders, folderId);
  let fileCount = 0;
  let totalSize = 0;
  for (const file of files) {
    if (file.folderId && descendants.has(file.folderId)) {
      fileCount += 1;
      totalSize += file.size;
    }
  }
  const subfolderCount = folders.filter((f) => f.parentId === folderId).length;
  return { fileCount, subfolderCount, totalSize };
}
