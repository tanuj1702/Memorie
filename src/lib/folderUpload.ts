export interface FolderUploadEntry {
  /** Path relative to the upload base folder, e.g. ["Vacation", "Day 1"] */
  folderSegments: string[];
  file: File;
}

export interface FolderUploadBundle {
  /** Explicit folder paths (ensures empty subfolders are preserved when dragged & dropped) */
  emptyFolderPaths: string[][];
  entries: FolderUploadEntry[];
  hasDirectoryStructure: boolean;
}

const IGNORED_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

function isIgnoredSegment(segment: string): boolean {
  const lower = segment.toLowerCase();
  return lower === '__macosx' || IGNORED_NAMES.has(lower);
}

function shouldIgnoreFile(file: File, folderSegments: string[]): boolean {
  if (IGNORED_NAMES.has(file.name.toLowerCase())) return true;
  if (folderSegments.some(isIgnoredSegment)) return true;
  return false;
}

/**
 * Extracts nested folder paths from a FileList returned by `<input type="file" webkitdirectory />`
 * or standard multi-file pickers.
 */
export function collectEntriesFromFileList(fileList: FileList | File[]): FolderUploadBundle {
  const files = Array.from(fileList);
  const entries: FolderUploadEntry[] = [];
  let hasDirectoryStructure = false;

  for (const file of files) {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const segments = rel
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);

    // Strip the trailing filename from webkitRelativePath to leave folder segments
    const folderSegments = segments.length > 1 ? segments.slice(0, -1) : [];
    if (folderSegments.length > 0) {
      hasDirectoryStructure = true;
    }
    if (shouldIgnoreFile(file, folderSegments)) continue;
    entries.push({ folderSegments, file });
  }

  return {
    emptyFolderPaths: [],
    entries,
    hasDirectoryStructure,
  };
}

interface FsEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}

interface FsFileEntryLike extends FsEntryLike {
  file: (success: (file: File) => void, error?: (err: unknown) => void) => void;
}

interface FsDirectoryEntryLike extends FsEntryLike {
  createReader: () => {
    readEntries: (
      success: (entries: FsEntryLike[]) => void,
      error?: (err: unknown) => void
    ) => void;
  };
}

function readAllDirectoryEntries(dir: FsDirectoryEntryLike): Promise<FsEntryLike[]> {
  return new Promise((resolve) => {
    const reader = dir.createReader();
    const collected: FsEntryLike[] = [];

    const readBatch = () => {
      reader.readEntries(
        (batch) => {
          if (!batch || batch.length === 0) {
            resolve(collected);
            return;
          }
          collected.push(...batch);
          readBatch();
        },
        () => resolve(collected)
      );
    };
    readBatch();
  });
}

function getFileFromEntry(fileEntry: FsFileEntryLike): Promise<File | null> {
  return new Promise((resolve) => {
    fileEntry.file(
      (f) => resolve(f),
      () => resolve(null)
    );
  });
}

/**
 * Recursively walks dropped files and folders using the FileSystem Entry API.
 * Preserves every nested subfolder (including empty folders) and loops readEntries()
 * so folders with more than 100 items are read completely.
 */
export async function collectEntriesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<FolderUploadBundle> {
  const items = Array.from(dataTransfer.items || []);
  const entries: FolderUploadEntry[] = [];
  const emptyFolderPaths: string[][] = [];
  let hasDirectoryStructure = false;

  const entryGetter = items
    .map((item) => {
      const fn = (item as DataTransferItem & { webkitGetAsEntry?: () => FsEntryLike | null })
        .webkitGetAsEntry;
      return typeof fn === 'function' ? fn.call(item) : null;
    })
    .filter((e): e is FsEntryLike => e !== null);

  if (entryGetter.length === 0) {
    return collectEntriesFromFileList(dataTransfer.files);
  }

  const walk = async (entry: FsEntryLike, currentPath: string[]) => {
    if (isIgnoredSegment(entry.name)) return;

    if (entry.isFile) {
      const file = await getFileFromEntry(entry as FsFileEntryLike);
      if (!file) return;
      if (shouldIgnoreFile(file, currentPath)) return;
      entries.push({ folderSegments: currentPath, file });
      return;
    }

    if (entry.isDirectory) {
      hasDirectoryStructure = true;
      const nextPath = [...currentPath, entry.name.trim()].filter(Boolean);
      const children = await readAllDirectoryEntries(entry as FsDirectoryEntryLike);
      const meaningfulChildren = children.filter((c) => !isIgnoredSegment(c.name));
      if (meaningfulChildren.length === 0) {
        emptyFolderPaths.push(nextPath);
        return;
      }
      for (const child of meaningfulChildren) {
        await walk(child, nextPath);
      }
    }
  };

  for (const rootEntry of entryGetter) {
    await walk(rootEntry, []);
  }

  return {
    emptyFolderPaths,
    entries,
    hasDirectoryStructure,
  };
}
