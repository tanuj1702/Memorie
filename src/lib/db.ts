import type {
  AutoLockMinutes,
  LocalAuthRecord,
  StorageEstimateInfo,
  VaultFile,
  VaultFolder,
} from '../types/vault';
import { createId, detectFileKind, getDescendantFolderIds, inferMimeType } from './format';

const DB_NAME = 'FolioVaultDB';
const DB_VERSION = 2;
const FOLDERS_STORE = 'folders';
const FILES_STORE = 'files';
const AUTH_STORE = 'auth';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser does not support local file storage (IndexedDB).'));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      dbPromise = null;
      reject(
        new Error(
          'Local storage timed out. If opened from a ZIP file, extract the folder first and open Memories-Offline.html in Chrome or Edge.'
        )
      );
    }, 4000);
    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cb();
    };
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      finish(() => {
        dbPromise = null;
        reject(err instanceof Error ? err : new Error('Browser blocked local storage on this file.'));
      });
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FOLDERS_STORE)) {
        const folderStore = db.createObjectStore(FOLDERS_STORE, { keyPath: 'id' });
        folderStore.createIndex('parentId', 'parentId', { unique: false });
      }
      if (!db.objectStoreNames.contains(FILES_STORE)) {
        const fileStore = db.createObjectStore(FILES_STORE, { keyPath: 'id' });
        fileStore.createIndex('folderId', 'folderId', { unique: false });
        fileStore.createIndex('kind', 'kind', { unique: false });
      }
      if (!db.objectStoreNames.contains(AUTH_STORE)) {
        db.createObjectStore(AUTH_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => finish(() => resolve(request.result));
    request.onerror = () =>
      finish(() => {
        dbPromise = null;
        reject(request.error || new Error('Failed to open local vault database.'));
      });
    request.onblocked = () =>
      finish(() => {
        dbPromise = null;
        reject(new Error('Local storage is blocked by another open tab or browser restriction.'));
      });
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Local storage operation failed.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Local storage transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('Local storage transaction aborted.'));
  });
}

async function generateImageThumbnail(blob: Blob): Promise<Blob | undefined> {
  if (typeof document === 'undefined' || blob.type === 'image/svg+xml') return undefined;
  return new Promise<Blob | undefined>((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 480;
        const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const width = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
        const height = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (thumb) => {
            URL.revokeObjectURL(url);
            resolve(thumb || undefined);
          },
          'image/jpeg',
          0.76
        );
      } catch {
        URL.revokeObjectURL(url);
        resolve(undefined);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(undefined);
    };
    img.src = url;
  });
}

async function extractTextPreview(blob: Blob): Promise<string> {
  try {
    const slice = blob.slice(0, 600);
    const text = await slice.text();
    return text.replace(/\r\n/g, '\n').trim().slice(0, 320);
  } catch {
    return '';
  }
}

export async function loadVault(): Promise<{ folders: VaultFolder[]; files: VaultFile[] }> {
  const db = await openDB();
  const tx = db.transaction([FOLDERS_STORE, FILES_STORE], 'readonly');
  const [folders, files] = await Promise.all([
    reqToPromise<VaultFolder[]>(tx.objectStore(FOLDERS_STORE).getAll()),
    reqToPromise<VaultFile[]>(tx.objectStore(FILES_STORE).getAll()),
  ]);
  await txDone(tx);
  return { folders: folders || [], files: files || [] };
}

export async function createFolder(name: string, parentId: string | null): Promise<VaultFolder> {
  const now = Date.now();
  const folder: VaultFolder = {
    id: createId('fld'),
    name: name.trim(),
    parentId,
    createdAt: now,
    updatedAt: now,
  };
  const db = await openDB();
  const tx = db.transaction(FOLDERS_STORE, 'readwrite');
  tx.objectStore(FOLDERS_STORE).put(folder);
  await txDone(tx);
  return folder;
}

export async function renameFolder(folderId: string, newName: string): Promise<VaultFolder> {
  const db = await openDB();
  const tx = db.transaction(FOLDERS_STORE, 'readwrite');
  const store = tx.objectStore(FOLDERS_STORE);
  const existing = await reqToPromise<VaultFolder | undefined>(store.get(folderId));
  if (!existing) throw new Error('Folder not found.');
  const updated: VaultFolder = {
    ...existing,
    name: newName.trim(),
    updatedAt: Date.now(),
  };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function moveFolder(folderId: string, newParentId: string | null): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(FOLDERS_STORE, 'readwrite');
  const store = tx.objectStore(FOLDERS_STORE);
  const allFolders = await reqToPromise<VaultFolder[]>(store.getAll());
  if (newParentId) {
    const descendants = getDescendantFolderIds(allFolders, folderId);
    if (descendants.has(newParentId)) {
      throw new Error('Cannot move a folder inside itself.');
    }
  }
  const existing = allFolders.find((f) => f.id === folderId);
  if (!existing) throw new Error('Folder not found.');
  store.put({
    ...existing,
    parentId: newParentId,
    updatedAt: Date.now(),
  });
  await txDone(tx);
}

export async function deleteFoldersRecursive(folderIds: string[]): Promise<void> {
  if (folderIds.length === 0) return;
  const db = await openDB();
  const tx = db.transaction([FOLDERS_STORE, FILES_STORE], 'readwrite');
  const folderStore = tx.objectStore(FOLDERS_STORE);
  const fileStore = tx.objectStore(FILES_STORE);

  const [allFolders, allFiles] = await Promise.all([
    reqToPromise<VaultFolder[]>(folderStore.getAll()),
    reqToPromise<VaultFile[]>(fileStore.getAll()),
  ]);

  const toDeleteFolders = new Set<string>();
  for (const id of folderIds) {
    const desc = getDescendantFolderIds(allFolders, id);
    desc.forEach((d) => toDeleteFolders.add(d));
  }

  for (const id of toDeleteFolders) {
    folderStore.delete(id);
  }
  for (const file of allFiles) {
    if (file.folderId && toDeleteFolders.has(file.folderId)) {
      fileStore.delete(file.id);
    }
  }
  await txDone(tx);
}

export async function saveUploadedFiles(
  fileList: File[],
  folderId: string | null
): Promise<VaultFile[]> {
  if (fileList.length === 0) return [];
  const records: VaultFile[] = [];

  for (const file of fileList) {
    const kind = detectFileKind(file.type, file.name);
    const mimeType = inferMimeType(file, kind);
    const blob = file.slice(0, file.size, mimeType);
    let thumbnailBlob: Blob | undefined;
    let textPreview: string | undefined;

    if (kind === 'image') {
      thumbnailBlob = await generateImageThumbnail(blob);
    } else if (kind === 'text') {
      textPreview = await extractTextPreview(blob);
    }

    const now = Date.now();
    records.push({
      id: createId('fil'),
      name: file.name,
      folderId,
      kind,
      mimeType,
      size: file.size,
      blob,
      thumbnailBlob,
      textPreview,
      createdAt: now,
      updatedAt: now,
    });
  }

  const db = await openDB();
  const tx = db.transaction(FILES_STORE, 'readwrite');
  const store = tx.objectStore(FILES_STORE);
  for (const rec of records) {
    store.put(rec);
  }
  await txDone(tx);
  return records;
}

export interface FolderUploadProgress {
  done: number;
  total: number;
  currentPath: string;
}

export async function saveFolderTreeUpload(
  entries: Array<{ folderSegments: string[]; file: File }>,
  emptyFolderPaths: string[][],
  baseFolderId: string | null,
  onProgress?: (progress: FolderUploadProgress) => void
): Promise<{
  createdFolders: VaultFolder[];
  savedFiles: VaultFile[];
  totalFolderCount: number;
}> {
  if (entries.length === 0 && emptyFolderPaths.length === 0) {
    return { createdFolders: [], savedFiles: [], totalFolderCount: 0 };
  }

  const db = await openDB();
  const readTx = db.transaction(FOLDERS_STORE, 'readonly');
  const existingFolders = await reqToPromise<VaultFolder[]>(
    readTx.objectStore(FOLDERS_STORE).getAll()
  );
  await txDone(readTx);

  // Map `${parentId || 'ROOT'}::${lowercaseName}` -> VaultFolder
  const lookup = new Map<string, VaultFolder>();
  for (const f of existingFolders) {
    lookup.set(`${f.parentId || 'ROOT'}::${f.name.trim().toLowerCase()}`, f);
  }

  const createdFolders: VaultFolder[] = [];
  const createdIds = new Set<string>();

  const ensureFolderPath = (segments: string[]): string | null => {
    let parentId = baseFolderId;
    for (const rawSeg of segments) {
      const name = rawSeg.trim();
      if (!name) continue;
      const key = `${parentId || 'ROOT'}::${name.toLowerCase()}`;
      const existing = lookup.get(key);
      if (existing) {
        parentId = existing.id;
      } else {
        const now = Date.now();
        const folder: VaultFolder = {
          id: createId('fld'),
          name,
          parentId,
          createdAt: now,
          updatedAt: now,
        };
        lookup.set(key, folder);
        createdFolders.push(folder);
        createdIds.add(folder.id);
        parentId = folder.id;
      }
    }
    return parentId;
  };

  // Ensure any empty subfolders first
  for (const segments of emptyFolderPaths) {
    ensureFolderPath(segments);
  }

  // Ensure all folders containing files
  const preparedFiles: Array<{ folderId: string | null; file: File; pathLabel: string }> = [];
  for (const entry of entries) {
    const folderId = ensureFolderPath(entry.folderSegments);
    const pathLabel =
      entry.folderSegments.length > 0
        ? `${entry.folderSegments.join('/')}/${entry.file.name}`
        : entry.file.name;
    preparedFiles.push({ folderId, file: entry.file, pathLabel });
  }

  // Write folders in one transaction so even large trees commit swiftly
  if (createdFolders.length > 0) {
    const folderTx = db.transaction(FOLDERS_STORE, 'readwrite');
    const folderStore = folderTx.objectStore(FOLDERS_STORE);
    for (const f of createdFolders) {
      folderStore.put(f);
    }
    await txDone(folderTx);
  }

  // Process and save files in batches to keep memory smooth on Android/PC
  const savedFiles: VaultFile[] = [];
  const total = preparedFiles.length;
  const BATCH_SIZE = 10;

  for (let start = 0; start < total; start += BATCH_SIZE) {
    const slice = preparedFiles.slice(start, start + BATCH_SIZE);
    const batchRecords: VaultFile[] = [];

    for (let j = 0; j < slice.length; j++) {
      const { folderId, file, pathLabel } = slice[j];
      const idx = start + j;
      onProgress?.({ done: idx, total, currentPath: pathLabel });

      const kind = detectFileKind(file.type, file.name);
      const mimeType = inferMimeType(file, kind);
      const blob = file.slice(0, file.size, mimeType);
      let thumbnailBlob: Blob | undefined;
      let textPreview: string | undefined;

      if (kind === 'image') {
        thumbnailBlob = await generateImageThumbnail(blob);
      } else if (kind === 'text') {
        textPreview = await extractTextPreview(blob);
      }

      const now = Date.now();
      batchRecords.push({
        id: createId('fil'),
        name: file.name,
        folderId,
        kind,
        mimeType,
        size: file.size,
        blob,
        thumbnailBlob,
        textPreview,
        createdAt: now,
        updatedAt: now,
      });
    }

    const fileTx = db.transaction(FILES_STORE, 'readwrite');
    const fileStore = fileTx.objectStore(FILES_STORE);
    for (const rec of batchRecords) {
      fileStore.put(rec);
    }
    await txDone(fileTx);
    savedFiles.push(...batchRecords);
  }

  if (total > 0) {
    onProgress?.({ done: total, total, currentPath: 'Done' });
  }

  return {
    createdFolders,
    savedFiles,
    totalFolderCount: createdIds.size,
  };
}

export async function createTextFile(
  name: string,
  content: string,
  folderId: string | null
): Promise<VaultFile> {
  const safeName = /\.[a-z0-9]+$/i.test(name.trim()) ? name.trim() : `${name.trim()}.txt`;
  const kind = detectFileKind('text/plain', safeName);
  const mimeType = safeName.toLowerCase().endsWith('.md')
    ? 'text/markdown'
    : safeName.toLowerCase().endsWith('.json')
    ? 'application/json'
    : safeName.toLowerCase().endsWith('.csv')
    ? 'text/csv'
    : 'text/plain';
  const blob = new Blob([content], { type: mimeType });
  const now = Date.now();
  const record: VaultFile = {
    id: createId('fil'),
    name: safeName,
    folderId,
    kind: kind === 'other' ? 'text' : kind,
    mimeType,
    size: blob.size,
    blob,
    textPreview: content.replace(/\r\n/g, '\n').trim().slice(0, 320),
    createdAt: now,
    updatedAt: now,
  };
  const db = await openDB();
  const tx = db.transaction(FILES_STORE, 'readwrite');
  tx.objectStore(FILES_STORE).put(record);
  await txDone(tx);
  return record;
}

export async function updateTextFileContent(
  fileId: string,
  content: string,
  newName?: string
): Promise<VaultFile> {
  const db = await openDB();
  const tx = db.transaction(FILES_STORE, 'readwrite');
  const store = tx.objectStore(FILES_STORE);
  const existing = await reqToPromise<VaultFile | undefined>(store.get(fileId));
  if (!existing) throw new Error('File not found.');
  const updatedBlob = new Blob([content], { type: existing.mimeType || 'text/plain' });
  const updated: VaultFile = {
    ...existing,
    name: newName ? newName.trim() : existing.name,
    blob: updatedBlob,
    size: updatedBlob.size,
    textPreview: content.replace(/\r\n/g, '\n').trim().slice(0, 320),
    updatedAt: Date.now(),
  };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function renameFile(fileId: string, newName: string): Promise<VaultFile> {
  const db = await openDB();
  const tx = db.transaction(FILES_STORE, 'readwrite');
  const store = tx.objectStore(FILES_STORE);
  const existing = await reqToPromise<VaultFile | undefined>(store.get(fileId));
  if (!existing) throw new Error('File not found.');
  const trimmed = newName.trim();
  const updated: VaultFile = {
    ...existing,
    name: trimmed,
    kind: detectFileKind(existing.mimeType, trimmed),
    updatedAt: Date.now(),
  };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function moveFiles(fileIds: string[], targetFolderId: string | null): Promise<void> {
  if (fileIds.length === 0) return;
  const db = await openDB();
  const tx = db.transaction(FILES_STORE, 'readwrite');
  const store = tx.objectStore(FILES_STORE);
  const now = Date.now();
  for (const id of fileIds) {
    const existing = await reqToPromise<VaultFile | undefined>(store.get(id));
    if (existing) {
      store.put({
        ...existing,
        folderId: targetFolderId,
        updatedAt: now,
      });
    }
  }
  await txDone(tx);
}

export async function deleteFiles(fileIds: string[]): Promise<void> {
  if (fileIds.length === 0) return;
  const db = await openDB();
  const tx = db.transaction(FILES_STORE, 'readwrite');
  const store = tx.objectStore(FILES_STORE);
  for (const id of fileIds) {
    store.delete(id);
  }
  await txDone(tx);
}

export async function putImportedVaultData(
  folders: VaultFolder[],
  files: VaultFile[]
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([FOLDERS_STORE, FILES_STORE], 'readwrite');
  const folderStore = tx.objectStore(FOLDERS_STORE);
  const fileStore = tx.objectStore(FILES_STORE);
  for (const folder of folders) folderStore.put(folder);
  for (const file of files) fileStore.put(file);
  await txDone(tx);
}

export async function clearAllVaultData(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([FOLDERS_STORE, FILES_STORE], 'readwrite');
  tx.objectStore(FOLDERS_STORE).clear();
  tx.objectStore(FILES_STORE).clear();
  await txDone(tx);
}

export async function getStorageEstimate(): Promise<StorageEstimateInfo> {
  let usedBytes = 0;
  let quotaBytes = 0;
  let persisted = false;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      const est = await navigator.storage.estimate();
      usedBytes = est.usage ?? 0;
      quotaBytes = est.quota ?? 0;
    } catch {
      // ignore unsupported estimate
    }
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
    } catch {
      // ignore unsupported persisted check
    }
  }
  return { usedBytes, quotaBytes, persisted };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}

export async function loadAuthRecord(): Promise<LocalAuthRecord | null> {
  const db = await openDB();
  const tx = db.transaction(AUTH_STORE, 'readonly');
  const record = await reqToPromise<LocalAuthRecord | undefined>(
    tx.objectStore(AUTH_STORE).get('primary')
  );
  await txDone(tx);
  return record ?? null;
}

export async function saveAuthRecord(record: LocalAuthRecord): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(AUTH_STORE, 'readwrite');
  tx.objectStore(AUTH_STORE).put(record);
  await txDone(tx);
}

export async function updateAuthAutoLock(minutes: AutoLockMinutes): Promise<LocalAuthRecord | null> {
  const db = await openDB();
  const tx = db.transaction(AUTH_STORE, 'readwrite');
  const store = tx.objectStore(AUTH_STORE);
  const existing = await reqToPromise<LocalAuthRecord | undefined>(store.get('primary'));
  if (!existing) {
    await txDone(tx);
    return null;
  }
  const updated: LocalAuthRecord = {
    ...existing,
    autoLockMinutes: minutes,
    updatedAt: Date.now(),
  };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function recordAuthFailure(
  failedAttempts: number,
  lockedUntil: number
): Promise<LocalAuthRecord | null> {
  const db = await openDB();
  const tx = db.transaction(AUTH_STORE, 'readwrite');
  const store = tx.objectStore(AUTH_STORE);
  const existing = await reqToPromise<LocalAuthRecord | undefined>(store.get('primary'));
  if (!existing) {
    await txDone(tx);
    return null;
  }
  const updated: LocalAuthRecord = {
    ...existing,
    failedAttempts,
    lockedUntil,
  };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function resetAuthFailures(): Promise<LocalAuthRecord | null> {
  return recordAuthFailure(0, 0);
}

export async function deleteAuthRecord(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(AUTH_STORE, 'readwrite');
  tx.objectStore(AUTH_STORE).delete('primary');
  await txDone(tx);
}

export async function resetVaultAndAuth(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([FOLDERS_STORE, FILES_STORE, AUTH_STORE], 'readwrite');
  tx.objectStore(FOLDERS_STORE).clear();
  tx.objectStore(FILES_STORE).clear();
  tx.objectStore(AUTH_STORE).clear();
  await txDone(tx);
}

