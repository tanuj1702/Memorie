import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FileText,
  Film,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderUp,
  HardDrive,
  Home,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Lock,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
  UserRound,
  X,
} from 'lucide-react';
import type {
  FilterKind,
  LocalAuthRecord,
  SortDir,
  SortKey,
  StorageEstimateInfo,
  VaultFile,
  VaultFolder,
  ViewMode,
} from './types/vault';
import {
  clearAllVaultData,
  createFolder,
  createTextFile,
  deleteFiles,
  deleteFoldersRecursive,
  getStorageEstimate,
  loadAuthRecord,
  loadVault,
  moveFiles,
  moveFolder,
  putImportedVaultData,
  renameFile,
  renameFolder,
  requestPersistentStorage,
  saveFolderTreeUpload,
  saveUploadedFiles,
  updateTextFileContent,
  type FolderUploadProgress,
} from './lib/db';
import {
  collectEntriesFromDataTransfer,
  collectEntriesFromFileList,
} from './lib/folderUpload';
import { downloadBlob } from './lib/exporter';
import { formatBytes, getFolderBreadcrumbs, getFolderStats } from './lib/format';
import { FileItem, FolderItem } from './components/FileCard';
import { MediaViewerModal } from './components/MediaViewerModal';
import {
  ConfirmDialog,
  MoveItemsDialog,
  NameDialog,
  NewTextNoteDialog,
} from './components/FolderDialogs';
import { ShareStudioModal } from './components/ShareStudioModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthGate } from './components/AuthGate';
import { AccountModal } from './components/AccountModal';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'default' | 'error';
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authRecord, setAuthRecord] = useState<LocalAuthRecord | null>(null);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [setupSkipped, setSetupSkipped] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const [folders, setFolders] = useState<VaultFolder[]>([]);
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [filterKind, setFilterKind] = useState<FilterKind>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<FolderUploadProgress | null>(null);
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(() => new Set());

  const [storageInfo, setStorageInfo] = useState<StorageEstimateInfo>({
    usedBytes: 0,
    quotaBytes: 0,
    persisted: false,
  });

  // Modals & dialogs
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [newFolderModal, setNewFolderModal] = useState<{
    open: boolean;
    parentId: string | null;
  }>({ open: false, parentId: null });
  const [newNoteOpen, setNewNoteOpen] = useState(false);
  const [renamingFolder, setRenamingFolder] = useState<VaultFolder | null>(null);
  const [renamingFile, setRenamingFile] = useState<VaultFile | null>(null);
  const [moveDialog, setMoveDialog] = useState<{
    fileIds: string[];
    folderIds: string[];
  } | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    fileIds: string[];
    folderIds: string[];
    title: string;
    description: string;
    clearAll?: boolean;
  } | null>(null);
  const [shareModal, setShareModal] = useState<{
    open: boolean;
    focusedFolderId?: string | null;
  }>({ open: false });

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const folderUploadTargetRef = useRef<string | null>(null);
  const dragDepthRef = useRef(0);

  // Attach webkitdirectory attribute directly on the DOM node (React 19 + TS strict safe)
  useEffect(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
  }, []);

  const showToast = useCallback((text: string, tone: 'default' | 'error' = 'default') => {
    const id = Date.now();
    setToast({ id, text, tone });
    setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 3200);
  }, []);

  const refreshStorage = useCallback(async () => {
    const est = await getStorageEstimate();
    setStorageInfo(est);
  }, []);

  const refreshVault = useCallback(async () => {
    setLoading(true);
    try {
      const data = await loadVault();
      setFolders(data.folders);
      setFiles(data.files);
      setLoadError(null);
      await refreshStorage();
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to access local device storage.'
      );
    } finally {
      setLoading(false);
    }
  }, [refreshStorage]);

  const clearInMemoryVault = useCallback(() => {
    setFolders([]);
    setFiles([]);
    setCurrentFolderId(null);
    setFilterKind('all');
    setSearchQuery('');
    setSelectedFileIds([]);
    setSelectedFolderIds([]);
    setViewerIndex(null);
    setNewFolderModal({ open: false, parentId: null });
    setNewNoteOpen(false);
    setRenamingFolder(null);
    setRenamingFile(null);
    setMoveDialog(null);
    setDeleteDialog(null);
    setShareModal({ open: false });
    setAccountModalOpen(false);
  }, []);

  const handleLockVault = useCallback(() => {
    clearInMemoryVault();
    setIsUnlocked(false);
  }, [clearInMemoryVault]);

  // Check whether a local Login ID & password exists on this device
  useEffect(() => {
    let active = true;
    loadAuthRecord()
      .then((rec) => {
        if (!active) return;
        setAuthRecord(rec);
        setAuthReady(true);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to access local device storage.'
        );
        setAuthReady(true);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const canAccessWorkspace = authReady && (isUnlocked || (authRecord === null && setupSkipped));

  // Only load local files once the user is unlocked (or skipped initial setup)
  useEffect(() => {
    if (!canAccessWorkspace) return;
    refreshVault();
  }, [canAccessWorkspace, refreshVault]);

  // Optional auto-lock after inactivity when a Login ID & password is enabled
  useEffect(() => {
    if (!authRecord || !isUnlocked || !authRecord.autoLockMinutes) return;
    const timeoutMs = authRecord.autoLockMinutes * 60 * 1000;
    let timerId = window.setTimeout(handleLockVault, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(handleLockVault, timeoutMs);
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    for (const evt of events) {
      window.addEventListener(evt, resetTimer, { passive: true });
    }
    return () => {
      window.clearTimeout(timerId);
      for (const evt of events) {
        window.removeEventListener(evt, resetTimer);
      }
    };
  }, [authRecord, isUnlocked, handleLockVault]);

  // Clear selection when changing folders
  const navigateToFolder = useCallback((folderId: string | null) => {
    setCurrentFolderId(folderId);
    setFilterKind('all');
    setSearchQuery('');
    setSelectedFileIds([]);
    setSelectedFolderIds([]);
  }, []);

  const handleNavFilter = useCallback((kind: FilterKind) => {
    setFilterKind(kind);
    setSelectedFileIds([]);
    setSelectedFolderIds([]);
    if (kind === 'all') {
      // Keep current folder
    }
  }, []);

  const folderMap = useMemo(() => {
    const m = new Map<string, VaultFolder>();
    for (const f of folders) m.set(f.id, f);
    return m;
  }, [folders]);

  const breadcrumbs = useMemo(
    () => getFolderBreadcrumbs(folders, currentFolderId),
    [folders, currentFolderId]
  );

  const currentFolder = currentFolderId ? folderMap.get(currentFolderId) || null : null;

  const isSearching = searchQuery.trim().length > 0;
  const isGlobalKindFilter = filterKind !== 'all';

  const visibleFolders = useMemo(() => {
    if (isGlobalKindFilter) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? folders.filter((f) => f.name.toLowerCase().includes(q))
      : folders.filter((f) => (f.parentId || null) === currentFolderId);

    return [...list].sort((a, b) => {
      const cmp =
        sortKey === 'date'
          ? a.updatedAt - b.updatedAt
          : a.name.localeCompare(b.name, undefined, { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [folders, currentFolderId, isGlobalKindFilter, searchQuery, sortKey, sortDir]);

  const visibleFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = files.filter((file) => {
      if (filterKind !== 'all' && file.kind !== filterKind) return false;
      if (q) {
        return (
          file.name.toLowerCase().includes(q) ||
          (file.textPreview || '').toLowerCase().includes(q)
        );
      }
      if (filterKind !== 'all') return true;
      return (file.folderId || null) === currentFolderId;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      } else if (sortKey === 'size') {
        cmp = a.size - b.size;
      } else if (sortKey === 'kind') {
        cmp = a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name);
      } else {
        cmp = a.updatedAt - b.updatedAt;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [files, currentFolderId, filterKind, searchQuery, sortKey, sortDir]);

  const vaultStats = useMemo(() => {
    let photos = 0;
    let videos = 0;
    let texts = 0;
    let totalBytes = 0;
    for (const f of files) {
      if (f.kind === 'image') photos += 1;
      else if (f.kind === 'video') videos += 1;
      else if (f.kind === 'text') texts += 1;
      totalBytes += f.size;
    }
    return { photos, videos, texts, totalBytes };
  }, [files]);

  const selectionCount = selectedFileIds.length + selectedFolderIds.length;
  const selectionMode = selectionCount > 0;

  const toggleSelectFile = useCallback((fileId: string) => {
    setSelectedFileIds((prev) =>
      prev.includes(fileId) ? prev.filter((id) => id !== fileId) : [...prev, fileId]
    );
  }, []);

  const toggleSelectFolder = useCallback((folderId: string) => {
    setSelectedFolderIds((prev) =>
      prev.includes(folderId) ? prev.filter((id) => id !== folderId) : [...prev, folderId]
    );
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedFileIds([]);
    setSelectedFolderIds([]);
  }, []);

  const selectAllVisible = useCallback(() => {
    setSelectedFolderIds(visibleFolders.map((f) => f.id));
    setSelectedFileIds(visibleFiles.map((f) => f.id));
  }, [visibleFolders, visibleFiles]);

  // Upload handler
  const handleFilesAdded = useCallback(
    async (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList);
      if (incoming.length === 0) return;
      setIsUploading(true);
      try {
        const saved = await saveUploadedFiles(incoming, currentFolderId);
        setFiles((prev) => [...prev, ...saved]);
        await refreshStorage();
        showToast(
          saved.length === 1
            ? `Saved "${saved[0].name}" on this device`
            : `Saved ${saved.length} files on this device`
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Could not save file on this device.',
          'error'
        );
      } finally {
        setIsUploading(false);
      }
    },
    [currentFolderId, refreshStorage, showToast]
  );

  // Drag and drop on main canvas
  const handleDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const openFolderPickerFor = useCallback(
    (targetParentId: string | null) => {
      folderUploadTargetRef.current = targetParentId;
      folderInputRef.current?.click();
    },
    []
  );

  const handleFolderBundleUpload = useCallback(
    async (
      entries: Array<{ folderSegments: string[]; file: File }>,
      emptyFolderPaths: string[][],
      baseFolderId: string | null
    ) => {
      if (entries.length === 0 && emptyFolderPaths.length === 0) return;
      setIsUploading(true);
      setUploadProgress({
        done: 0,
        total: entries.length,
        currentPath: 'Scanning folder structure...',
      });
      try {
        const result = await saveFolderTreeUpload(
          entries,
          emptyFolderPaths,
          baseFolderId,
          (prog) => setUploadProgress(prog)
        );
        await refreshVault();
        if (baseFolderId) {
          setExpandedFolderIds((prev) => {
            const next = new Set(prev);
            next.add(baseFolderId);
            return next;
          });
        }
        const folderWord = result.totalFolderCount === 1 ? 'folder' : 'folders';
        const fileWord = result.savedFiles.length === 1 ? 'file' : 'files';
        if (result.totalFolderCount > 0 && result.savedFiles.length > 0) {
          showToast(
            `Uploaded ${result.totalFolderCount} ${folderWord} and ${result.savedFiles.length} ${fileWord}`
          );
        } else if (result.totalFolderCount > 0) {
          showToast(`Created ${result.totalFolderCount} ${folderWord}`);
        } else {
          showToast(
            `Saved ${result.savedFiles.length} ${fileWord} on this device`
          );
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Could not upload folder.',
          'error'
        );
      } finally {
        setIsUploading(false);
        setUploadProgress(null);
      }
    },
    [refreshVault, showToast]
  );

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    try {
      const bundle = await collectEntriesFromDataTransfer(e.dataTransfer);
      if (bundle.hasDirectoryStructure) {
        await handleFolderBundleUpload(
          bundle.entries,
          bundle.emptyFolderPaths,
          currentFolderId
        );
      } else if (bundle.entries.length > 0) {
        await handleFilesAdded(bundle.entries.map((item) => item.file));
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not read dropped folder.',
        'error'
      );
    }
  };

  // Folder & File CRUD handlers
  const handleCreateFolder = async (name: string) => {
    const targetParentId = newFolderModal.parentId;
    try {
      const folder = await createFolder(name, targetParentId);
      setFolders((prev) => [...prev, folder]);
      if (targetParentId) {
        setExpandedFolderIds((prev) => {
          const next = new Set(prev);
          next.add(targetParentId);
          return next;
        });
      }
      setNewFolderModal({ open: false, parentId: null });
      showToast(
        targetParentId
          ? `Created subfolder "${folder.name}"`
          : `Created folder "${folder.name}"`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create folder.', 'error');
    }
  };

  const handleCreateTextNote = async (filename: string, content: string) => {
    try {
      const record = await createTextFile(filename, content, currentFolderId);
      setFiles((prev) => [...prev, record]);
      setNewNoteOpen(false);
      await refreshStorage();
      showToast(`Saved "${record.name}" on this device`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save text file.', 'error');
    }
  };

  const handleRenameFolder = async (newName: string) => {
    if (!renamingFolder) return;
    try {
      const updated = await renameFolder(renamingFolder.id, newName);
      setFolders((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setRenamingFolder(null);
      showToast(`Renamed folder to "${updated.name}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not rename folder.', 'error');
    }
  };

  const handleRenameFile = async (newName: string) => {
    if (!renamingFile) return;
    try {
      const updated = await renameFile(renamingFile.id, newName);
      setFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setRenamingFile(null);
      showToast(`Renamed to "${updated.name}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not rename file.', 'error');
    }
  };

  const handleSaveTextContent = async (fileId: string, content: string) => {
    const updated = await updateTextFileContent(fileId, content);
    setFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
    await refreshStorage();
    showToast(`Saved changes to "${updated.name}"`);
  };

  const handleMoveConfirm = async (targetFolderId: string | null) => {
    if (!moveDialog) return;
    try {
      for (const fid of moveDialog.folderIds) {
        await moveFolder(fid, targetFolderId);
      }
      if (moveDialog.fileIds.length > 0) {
        await moveFiles(moveDialog.fileIds, targetFolderId);
      }
      await refreshVault();
      clearSelection();
      setMoveDialog(null);
      const targetName = targetFolderId ? folderMap.get(targetFolderId)?.name || 'folder' : 'Home';
      showToast(`Moved to ${targetName}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not move items.', 'error');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteDialog) return;
    try {
      if (deleteDialog.clearAll) {
        await clearAllVaultData();
        setFolders([]);
        setFiles([]);
        setCurrentFolderId(null);
        clearSelection();
        setViewerIndex(null);
        await refreshStorage();
        showToast('Removed all local files from this device');
      } else {
        if (deleteDialog.folderIds.length > 0) {
          await deleteFoldersRecursive(deleteDialog.folderIds);
        }
        if (deleteDialog.fileIds.length > 0) {
          await deleteFiles(deleteDialog.fileIds);
        }
        if (currentFolderId && deleteDialog.folderIds.includes(currentFolderId)) {
          setCurrentFolderId(null);
        }
        await refreshVault();
        clearSelection();
        if (viewerIndex !== null) {
          setViewerIndex(null);
        }
        showToast('Deleted from this device');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setDeleteDialog(null);
    }
  };

  const handleImportBackup = async (importedFolders: VaultFolder[], importedFiles: VaultFile[]) => {
    await putImportedVaultData(importedFolders, importedFiles);
    await refreshVault();
    showToast(`Imported ${importedFiles.length} files to this device`);
  };

  const handleRequestPersist = async () => {
    const ok = await requestPersistentStorage();
    await refreshStorage();
    return ok;
  };

  const cycleSort = () => {
    const order: SortKey[] = ['date', 'name', 'size', 'kind'];
    if (sortDir === 'desc') {
      setSortDir('asc');
    } else {
      const next = order[(order.indexOf(sortKey) + 1) % order.length];
      setSortKey(next);
      setSortDir(next === 'date' ? 'desc' : 'asc');
    }
  };

  const sortLabel =
    sortKey === 'date' ? 'Date' : sortKey === 'name' ? 'Name' : sortKey === 'size' ? 'Size' : 'Type';

  const toggleExpandFolder = useCallback((folderId: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }, []);

  // Automatically expand ancestor chain of the currently open folder
  useEffect(() => {
    if (!currentFolderId) return;
    const trail = getFolderBreadcrumbs(folders, currentFolderId);
    if (trail.length === 0) return;
    setExpandedFolderIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const f of trail) {
        if (!next.has(f.id)) {
          next.add(f.id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [currentFolderId, folders]);

  // Recursive collapsible sidebar folder tree renderer
  const renderSidebarTree = (parentId: string | null, depth: number) => {
    const children = folders
      .filter((f) => (f.parentId || null) === parentId)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    return children.map((folder) => {
      const isActive = currentFolderId === folder.id && filterKind === 'all';
      const hasSubfolders = folders.some((f) => f.parentId === folder.id);
      const isExpanded = expandedFolderIds.has(folder.id);
      return (
        <React.Fragment key={folder.id}>
          <div
            style={{ paddingLeft: `${4 + depth * 12}px` }}
            className={`group flex items-center gap-0.5 pr-1 min-h-[36px] rounded-lg text-sm transition-colors ${
              isActive
                ? 'bg-blue-50 text-blue-800 font-semibold'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {hasSubfolders ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpandFolder(folder.id);
                }}
                aria-label={isExpanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
                className="w-6 h-6 flex items-center justify-center rounded text-slate-400 hover:text-slate-700 shrink-0"
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-6 h-6 shrink-0" aria-hidden="true" />
            )}

            <button
              type="button"
              onClick={() => navigateToFolder(folder.id)}
              className="flex items-center gap-2 flex-1 min-w-0 py-1.5 text-left"
            >
              {isActive ? (
                <FolderOpen className="w-4 h-4 text-blue-700 shrink-0" />
              ) : (
                <Folder className="w-4 h-4 text-slate-400 shrink-0" />
              )}
              <span className="truncate flex-1">{folder.name}</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setNewFolderModal({ open: true, parentId: folder.id });
              }}
              aria-label={`New subfolder inside ${folder.name}`}
              title={`New subfolder inside ${folder.name}`}
              className="w-6 h-6 flex items-center justify-center rounded text-slate-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-blue-700 hover:bg-blue-100/70 transition-all shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          {hasSubfolders && isExpanded && renderSidebarTree(folder.id, depth + 1)}
        </React.Fragment>
      );
    });
  };

  const sectionTitle = isSearching
    ? `Search results`
    : filterKind === 'image'
    ? 'All photos'
    : filterKind === 'video'
    ? 'All videos'
    : filterKind === 'text'
    ? 'All text files'
    : currentFolder
    ? currentFolder.name
    : 'All files';

  const currentTotalBytes = visibleFiles.reduce((s, f) => s + f.size, 0);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-transparent text-[#2D1920]">
        <p className="font-display text-2xl font-semibold text-[#9F2E52] animate-pulse">
          Memories
        </p>
      </div>
    );
  }

  if (!canAccessWorkspace) {
    return (
      <AuthGate
        mode={authRecord ? 'login' : 'setup'}
        authRecord={authRecord}
        onAuthenticated={(record) => {
          setAuthRecord(record);
          setIsUnlocked(true);
          setSetupSkipped(false);
        }}
        onAuthRecordUpdated={(record) => setAuthRecord(record)}
        onSkipSetup={!authRecord ? () => setSetupSkipped(true) : undefined}
        onVaultReset={() => {
          clearInMemoryVault();
          setAuthRecord(null);
          setIsUnlocked(false);
          setSetupSkipped(false);
        }}
      />
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col bg-transparent text-[#2D1920]"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden native multi-file input (works with Android gallery, camera & file picker) */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,text/*,.txt,.md,.csv,.json,.log,.pdf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            handleFilesAdded(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Hidden whole-folder input (preserves all nested subfolders & files) */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            const bundle = collectEntriesFromFileList(e.target.files);
            handleFolderBundleUpload(
              bundle.entries,
              bundle.emptyFolderPaths,
              folderUploadTargetRef.current
            );
          }
          e.target.value = '';
        }}
      />

      {/* Top Bar Contract: [Wordmark] — [5 single-line nav links] — [1 primary CTA] */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 md:px-6 flex items-center justify-between gap-4 md:gap-8 pt-safe">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => navigateToFolder(null)}
          className="font-display text-xl font-semibold tracking-tight text-[#9F2E52] whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          Memories
        </button>

        {/* Zone 2: Desktop single-line nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          {(
            [
              { id: 'all', label: 'Files' },
              { id: 'image', label: 'Photos' },
              { id: 'video', label: 'Videos' },
              { id: 'text', label: 'Notes' },
            ] as const
          ).map((item) => {
            const active = filterKind === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavFilter(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  active
                    ? 'border-blue-700 text-slate-900 font-semibold'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShareModal({ open: true })}
            className="py-1 whitespace-nowrap shrink-0 border-b-2 border-transparent hover:text-slate-900 transition-colors"
          >
            Share
          </button>
        </nav>

        {/* Zone 3: Account/Lock + Primary Upload CTA */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            title={authRecord ? `Signed in as ${authRecord.loginId}` : 'Set up Login ID & password'}
            aria-label={authRecord ? `Account (${authRecord.loginId})` : 'Set up Login ID and password'}
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-blue-700 hover:border-blue-300 transition-colors shrink-0"
          >
            {authRecord ? (
              <UserRound className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>{isUploading ? 'Saving...' : 'Upload'}</span>
          </button>
        </div>
      </header>

      {/* Main layout: Sidebar (desktop) + Workspace */}
      <div className="flex-1 flex min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex md:flex-col w-64 lg:w-72 shrink-0 bg-white border-r border-slate-200 p-4 gap-5">
          {/* Quick create actions */}
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => openFolderPickerFor(currentFolderId)}
              className="w-full flex items-center gap-2.5 px-3 min-h-[42px] rounded-xl text-sm font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200/80 disabled:opacity-50 transition-colors"
            >
              <FolderUp className="w-4 h-4 text-blue-700 shrink-0" />
              <span className="truncate">Upload whole folder</span>
            </button>
            <button
              type="button"
              onClick={() => setNewFolderModal({ open: true, parentId: currentFolderId })}
              className="w-full flex items-center gap-2.5 px-3 min-h-[42px] rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <FolderPlus className="w-4 h-4 text-blue-700 shrink-0" />
              <span className="truncate">{currentFolder ? 'Create new subfolder' : 'Create new folder'}</span>
            </button>
            <button
              type="button"
              onClick={() => setNewNoteOpen(true)}
              className="w-full flex items-center gap-2.5 px-3 min-h-[42px] rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <FilePlus2 className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="truncate">New text file</span>
            </button>
            <button
              type="button"
              onClick={() => setShareModal({ open: true })}
              className="w-full flex items-center gap-2.5 px-3 min-h-[42px] rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <Share2 className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="truncate">Share & export offline</span>
            </button>
          </div>

          {/* Folder Tree */}
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between px-2 mb-2">
              <span className="text-xs font-semibold text-slate-500">Folders</span>
              <button
                type="button"
                onClick={() => setNewFolderModal({ open: true, parentId: null })}
                className="w-7 h-7 flex items-center justify-center rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-100"
                aria-label="Create root folder"
                title="Create folder"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-0.5 pr-1">
              <button
                type="button"
                onClick={() => navigateToFolder(null)}
                className={`w-full flex items-center gap-2 px-3 min-h-[38px] rounded-lg text-sm transition-colors text-left ${
                  currentFolderId === null && filterKind === 'all'
                    ? 'bg-blue-50 text-blue-800 font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Home className="w-4 h-4 shrink-0" />
                <span className="truncate flex-1">Home</span>
                <span className="text-xs text-slate-400 tabular-nums">{files.length}</span>
              </button>
              {renderSidebarTree(null, 1)}
            </div>
          </div>

          {/* Account, local device storage summary & PWA Install */}
          <div className="border-t border-slate-100 pt-4 space-y-3">
            {authRecord ? (
              <div className="flex items-center gap-1.5 px-1">
                <button
                  type="button"
                  onClick={() => setAccountModalOpen(true)}
                  className="flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 -ml-2 rounded-lg text-left hover:bg-slate-100 transition-colors"
                >
                  <UserRound className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  <span className="text-xs font-medium text-slate-800 truncate">
                    {authRecord.loginId}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleLockVault}
                  title="Lock vault now"
                  aria-label="Lock vault now"
                  className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition-colors shrink-0"
                >
                  <Lock className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl bg-blue-50 text-blue-800 text-xs font-medium hover:bg-blue-100 transition-colors text-left"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Set up Login ID & password</span>
              </button>
            )}
            <div className="px-1">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <HardDrive className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Saved on this device only</span>
              </div>
              <p className="mt-1 text-xs text-slate-500 tabular-nums pl-5.5">
                {formatBytes(vaultStats.totalBytes)} in vault
                {storageInfo.quotaBytes > 0
                  ? ` · ${formatBytes(storageInfo.quotaBytes)} free`
                  : ''}
              </p>
            </div>
            <PWAInstallButton />
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 md:pb-10">
          <div className="max-w-6xl mx-auto">
            {/* Breadcrumb & title row */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="min-w-0">
                {!isGlobalKindFilter && !isSearching && breadcrumbs.length > 0 && (
                  <nav
                    aria-label="Folder path"
                    className="flex items-center gap-1 text-xs font-medium text-slate-500 mb-1.5 flex-wrap"
                  >
                    <button
                      type="button"
                      onClick={() => navigateToFolder(null)}
                      className="hover:text-slate-900 px-1 py-0.5 rounded"
                    >
                      Home
                    </button>
                    {breadcrumbs.map((crumb) => (
                      <React.Fragment key={crumb.id}>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <button
                          type="button"
                          onClick={() => navigateToFolder(crumb.id)}
                          className="hover:text-slate-900 px-1 py-0.5 rounded truncate max-w-[160px]"
                        >
                          {crumb.name}
                        </button>
                      </React.Fragment>
                    ))}
                  </nav>
                )}

                <h1 className="font-display text-2xl sm:text-[30px] font-semibold tracking-tight text-slate-900 truncate">
                  {sectionTitle}
                </h1>

                <p className="mt-1 text-xs sm:text-sm text-slate-500 tabular-nums">
                  {visibleFolders.length > 0 &&
                    `${visibleFolders.length} ${visibleFolders.length === 1 ? 'folder' : 'folders'} · `}
                  {visibleFiles.length} {visibleFiles.length === 1 ? 'file' : 'files'}
                  {currentTotalBytes > 0 ? ` · ${formatBytes(currentTotalBytes)}` : ''}
                  {!isGlobalKindFilter && !isSearching && files.length > 0
                    ? ` · Device-only storage`
                    : ''}
                </p>
              </div>

              {/* Workspace actions (always reachable on mobile & desktop) */}
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => openFolderPickerFor(currentFolderId)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-800 hover:border-blue-300 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <FolderUp className="w-4 h-4 text-blue-700" />
                  <span>Upload folder</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewFolderModal({ open: true, parentId: currentFolderId })}
                  className="md:hidden inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <FolderPlus className="w-4 h-4 text-blue-700" />
                  <span>{currentFolder ? 'Create new subfolder' : 'Create new folder'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewNoteOpen(true)}
                  className="md:hidden inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <FilePlus2 className="w-4 h-4 text-slate-500" />
                  <span>Note</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setShareModal({
                      open: true,
                      focusedFolderId: currentFolderId || undefined,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-800 hover:border-blue-300 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4 text-blue-700" />
                  <span>{currentFolder ? 'Share folder' : 'Share offline file'}</span>
                </button>
              </div>
            </div>

            {/* Live folder upload progress banner */}
            {uploadProgress && (
              <div className="mt-4 rounded-xl bg-white border border-blue-200 p-3.5 shadow-sm">
                <div className="flex items-center justify-between gap-3 text-xs font-medium text-slate-800 mb-2">
                  <span className="truncate">
                    Uploading folder: {uploadProgress.currentPath}
                  </span>
                  <span className="tabular-nums text-slate-500 shrink-0">
                    {uploadProgress.done} / {uploadProgress.total}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-blue-700 transition-all duration-150"
                    style={{
                      width: `${
                        uploadProgress.total > 0
                          ? Math.max(4, Math.round((uploadProgress.done / uploadProgress.total) * 100))
                          : 50
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Toolbar: Search + Sort + Grid/List Toggle */}
            {(folders.length > 0 || files.length > 0) && (
              <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 sm:max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search folders, photos, videos, text..."
                    aria-label="Search files"
                    className="w-full h-11 pl-10 pr-9 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700"
                      aria-label="Clear search"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2">
                  <button
                    type="button"
                    onClick={cycleSort}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      {sortLabel} ({sortDir === 'asc' ? 'A–Z' : 'New'})
                    </span>
                  </button>

                  <div className="flex items-center p-1 rounded-xl bg-slate-200/70">
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      aria-label="Grid view"
                      className={`min-w-[36px] min-h-[32px] flex items-center justify-center rounded-lg transition-colors ${
                        viewMode === 'grid'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      aria-label="List view"
                      className={`min-w-[36px] min-h-[32px] flex items-center justify-center rounded-lg transition-colors ${
                        viewMode === 'list'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <List className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Batch selection bar */}
            {selectionMode && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 text-white px-4 py-2.5">
                <div className="flex items-center gap-3 text-sm">
                  <span className="font-semibold tabular-nums">{selectionCount} selected</span>
                  <button
                    type="button"
                    onClick={selectAllVisible}
                    className="text-xs text-slate-300 hover:text-white underline underline-offset-2"
                  >
                    Select all
                  </button>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShareModal({ open: true })}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setMoveDialog({
                        fileIds: selectedFileIds,
                        folderIds: selectedFolderIds,
                      })
                    }
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white"
                  >
                    <FolderInput className="w-3.5 h-3.5" />
                    <span>Move</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteDialog({
                        fileIds: selectedFileIds,
                        folderIds: selectedFolderIds,
                        title: `Delete ${selectionCount} selected ${selectionCount === 1 ? 'item' : 'items'}?`,
                        description:
                          'These items will be removed from this device only. Any folders selected will also remove the files inside them.',
                      })
                    }
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-red-600/90 hover:bg-red-600 text-xs font-medium text-white"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="min-h-[36px] px-2.5 rounded-lg text-xs text-slate-300 hover:text-white"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {/* Loading state */}
            {loading && (
              <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-white border border-slate-200 overflow-hidden animate-pulse"
                  >
                    <div className="aspect-[4/3] bg-slate-100" />
                    <div className="p-3 space-y-2">
                      <div className="h-3.5 bg-slate-100 rounded w-3/4" />
                      <div className="h-3 bg-slate-100 rounded w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Error state */}
            {!loading && loadError && (
              <div className="mt-8 rounded-2xl bg-red-50 border border-red-200 p-6 text-sm text-red-900">
                <p className="font-semibold">Local storage unavailable</p>
                <p className="mt-1">{loadError}</p>
                <p className="mt-2 text-xs text-red-700">
                  Tip: On PC, extract the ZIP folder first and open Memories-Offline.html in Chrome or Edge.
                </p>
              </div>
            )}

            {/* Populated content */}
            {!loading && !loadError && (visibleFolders.length > 0 || visibleFiles.length > 0) && (
              <div className="mt-6 space-y-7">
                {/* Folders section */}
                {visibleFolders.length > 0 && (
                  <section>
                    <h2 className="text-xs font-semibold text-slate-500 mb-3">
                      {isSearching ? 'Matching folders' : 'Folders'}
                    </h2>
                    {viewMode === 'list' ? (
                      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
                        {visibleFolders.map((folder) => {
                          const st = getFolderStats(folder.id, folders, files);
                          return (
                            <FolderItem
                              key={folder.id}
                              folder={folder}
                              fileCount={st.fileCount}
                              subfolderCount={st.subfolderCount}
                              totalSize={st.totalSize}
                              viewMode="list"
                              selected={selectedFolderIds.includes(folder.id)}
                              selectionMode={selectionMode}
                              onOpen={(f) => navigateToFolder(f.id)}
                              onToggleSelect={toggleSelectFolder}
                              onRename={(f) => setRenamingFolder(f)}
                              onMove={(f) =>
                                setMoveDialog({ fileIds: [], folderIds: [f.id] })
                              }
                              onCreateSubfolder={(f) =>
                                setNewFolderModal({ open: true, parentId: f.id })
                              }
                              onUploadIntoFolder={(f) => openFolderPickerFor(f.id)}
                              onShareFolder={(f) =>
                                setShareModal({ open: true, focusedFolderId: f.id })
                              }
                              onDelete={(f) =>
                                setDeleteDialog({
                                  fileIds: [],
                                  folderIds: [f.id],
                                  title: `Delete folder "${f.name}"?`,
                                  description:
                                    'This will permanently remove this folder and any subfolders or files inside it from this device.',
                                })
                              }
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                        {visibleFolders.map((folder) => {
                          const st = getFolderStats(folder.id, folders, files);
                          return (
                            <FolderItem
                              key={folder.id}
                              folder={folder}
                              fileCount={st.fileCount}
                              subfolderCount={st.subfolderCount}
                              totalSize={st.totalSize}
                              viewMode="grid"
                              selected={selectedFolderIds.includes(folder.id)}
                              selectionMode={selectionMode}
                              onOpen={(f) => navigateToFolder(f.id)}
                              onToggleSelect={toggleSelectFolder}
                              onRename={(f) => setRenamingFolder(f)}
                              onMove={(f) =>
                                setMoveDialog({ fileIds: [], folderIds: [f.id] })
                              }
                              onCreateSubfolder={(f) =>
                                setNewFolderModal({ open: true, parentId: f.id })
                              }
                              onUploadIntoFolder={(f) => openFolderPickerFor(f.id)}
                              onShareFolder={(f) =>
                                setShareModal({ open: true, focusedFolderId: f.id })
                              }
                              onDelete={(f) =>
                                setDeleteDialog({
                                  fileIds: [],
                                  folderIds: [f.id],
                                  title: `Delete folder "${f.name}"?`,
                                  description:
                                    'This will permanently remove this folder and any subfolders or files inside it from this device.',
                                })
                              }
                            />
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                {/* Files section */}
                {visibleFiles.length > 0 && (
                  <section>
                    <h2 className="text-xs font-semibold text-slate-500 mb-3">
                      {isSearching ? 'Matching files' : 'Files'}
                    </h2>
                    {viewMode === 'list' ? (
                      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
                        {visibleFiles.map((file, idx) => (
                          <FileItem
                            key={file.id}
                            file={file}
                            folderName={file.folderId ? folderMap.get(file.folderId)?.name : undefined}
                            showFolderName={isGlobalKindFilter || isSearching}
                            viewMode="list"
                            selected={selectedFileIds.includes(file.id)}
                            selectionMode={selectionMode}
                            onOpen={() => setViewerIndex(idx)}
                            onToggleSelect={toggleSelectFile}
                            onDownload={(f) => downloadBlob(f.blob, f.name)}
                            onRename={(f) => setRenamingFile(f)}
                            onMove={(f) => setMoveDialog({ fileIds: [f.id], folderIds: [] })}
                            onDelete={(f) =>
                              setDeleteDialog({
                                fileIds: [f.id],
                                folderIds: [],
                                title: `Delete "${f.name}"?`,
                                description: 'This file will be removed from this device.',
                              })
                            }
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                        {visibleFiles.map((file, idx) => (
                          <FileItem
                            key={file.id}
                            file={file}
                            folderName={file.folderId ? folderMap.get(file.folderId)?.name : undefined}
                            showFolderName={isGlobalKindFilter || isSearching}
                            viewMode="grid"
                            selected={selectedFileIds.includes(file.id)}
                            selectionMode={selectionMode}
                            onOpen={() => setViewerIndex(idx)}
                            onToggleSelect={toggleSelectFile}
                            onDownload={(f) => downloadBlob(f.blob, f.name)}
                            onRename={(f) => setRenamingFile(f)}
                            onMove={(f) => setMoveDialog({ fileIds: [f.id], folderIds: [] })}
                            onDelete={(f) =>
                              setDeleteDialog({
                                fileIds: [f.id],
                                folderIds: [],
                                title: `Delete "${f.name}"?`,
                                description: 'This file will be removed from this device.',
                              })
                            }
                          />
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </div>
            )}

            {/* Empty State */}
            {!loading && !loadError && visibleFolders.length === 0 && visibleFiles.length === 0 && (
              <div className="mt-8 rounded-2xl bg-white border border-dashed border-slate-300 px-6 py-12 sm:py-16 text-center">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center">
                  {isSearching ? (
                    <Search className="w-6 h-6" />
                  ) : filterKind === 'image' ? (
                    <ImageIcon className="w-6 h-6" />
                  ) : filterKind === 'video' ? (
                    <Film className="w-6 h-6" />
                  ) : filterKind === 'text' ? (
                    <FileText className="w-6 h-6" />
                  ) : (
                    <FolderPlus className="w-6 h-6" />
                  )}
                </div>

                <h2 className="mt-4 text-lg font-semibold text-slate-900">
                  {isSearching
                    ? 'No matching files or folders'
                    : currentFolder
                    ? `${currentFolder.name} is empty`
                    : filterKind === 'all'
                    ? 'Your local vault is empty'
                    : `No ${filterKind === 'image' ? 'photos' : filterKind === 'video' ? 'videos' : 'text files'} yet`}
                </h2>

                <p className="mt-2 max-w-md mx-auto text-sm text-slate-500 leading-relaxed">
                  {isSearching
                    ? 'Try a different keyword or clear the search filter.'
                    : 'Everything you add stays strictly on this device — no cloud uploads. When you are ready, export a single offline gallery file so recipients see only what you uploaded.'}
                </p>

                {!isSearching && (
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Upload photos, videos or text</span>
                    </button>
                    {!isGlobalKindFilter && (
                      <>
                        <button
                          type="button"
                          onClick={() => openFolderPickerFor(currentFolderId)}
                          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                        >
                          <FolderUp className="w-4 h-4 text-blue-700" />
                          <span>Upload whole folder</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setNewFolderModal({ open: true, parentId: currentFolderId })
                          }
                          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                        >
                          <FolderPlus className="w-4 h-4 text-slate-500" />
                          <span>{currentFolder ? 'Create new subfolder' : 'Create new folder'}</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setNewNoteOpen(true)}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                    >
                      <FilePlus2 className="w-4 h-4 text-slate-500" />
                      <span>New text file</span>
                    </button>
                  </div>
                )}

                {!isSearching && files.length === 0 && folders.length === 0 && (
                  <div className="mt-8 pt-6 border-t border-slate-100 max-w-lg mx-auto">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-left">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">1. Organize locally</p>
                        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                          Create folders and upload photos, videos, or notes straight into device memory.
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-slate-900">2. Open offline</p>
                        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                          Install to your Android home screen to open anytime with zero internet connection.
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-slate-900">3. Share cleanly</p>
                        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                          Export one view-only offline HTML file or ZIP with only the files you selected.
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 md:hidden flex justify-center">
                      <PWAInstallButton compact />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-zone navigation, compact h-16) */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {(
            [
              { id: 'all', label: 'Files', icon: Folder },
              { id: 'image', label: 'Photos', icon: ImageIcon },
              { id: 'video', label: 'Videos', icon: Film },
              { id: 'text', label: 'Notes', icon: FileText },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = filterKind === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleNavFilter(tab.id)}
                className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                  active ? 'text-blue-700 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] leading-none">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShareModal({ open: true })}
            className="flex flex-col items-center justify-center gap-1 min-h-[44px] text-slate-500 active:text-blue-700 transition-colors"
          >
            <Share2 className="w-5 h-5" />
            <span className="text-[11px] leading-none">Share</span>
          </button>
        </div>
      </nav>

      {/* Drag & drop overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-50 bg-blue-900/25 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none">
          <div className="rounded-2xl bg-white border-2 border-dashed border-blue-600 px-10 py-8 text-center shadow-xl">
            <FolderUp className="w-8 h-8 text-blue-700 mx-auto" />
            <p className="mt-3 text-base font-semibold text-slate-900">
              Drop files or whole folders here
            </p>
            <p className="mt-1 text-xs text-slate-500">
              All subfolders and files will be saved inside {currentFolder ? currentFolder.name : 'Home'}
            </p>
          </div>
        </div>
      )}

      {/* Offline indicator */}
      <OfflineIndicator />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto z-40 md:max-w-sm rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${
            toast.tone === 'error' ? 'bg-red-700 text-white' : 'bg-slate-900 text-white'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Fullscreen Media Viewer & Text Editor */}
      {viewerIndex !== null && visibleFiles[viewerIndex] && (
        <MediaViewerModal
          files={visibleFiles}
          activeIndex={viewerIndex}
          onClose={() => setViewerIndex(null)}
          onNavigate={(idx) => setViewerIndex(idx)}
          onDownload={(f) => downloadBlob(f.blob, f.name)}
          onDelete={(f) =>
            setDeleteDialog({
              fileIds: [f.id],
              folderIds: [],
              title: `Delete "${f.name}"?`,
              description: 'This file will be removed from this device.',
            })
          }
          onSaveText={handleSaveTextContent}
        />
      )}

      {/* Folder & Note Dialogs */}
      <NameDialog
        open={newFolderModal.open}
        title={newFolderModal.parentId ? 'Create new subfolder' : 'Create new folder'}
        subtitle={
          newFolderModal.parentId
            ? `Creating inside ${folderMap.get(newFolderModal.parentId)?.name || 'folder'}`
            : 'Creating at Home (top level)'
        }
        label={newFolderModal.parentId ? 'Subfolder name' : 'Folder name'}
        placeholder={newFolderModal.parentId ? 'e.g. Day 1' : 'e.g. Family Photos'}
        submitLabel={newFolderModal.parentId ? 'Create subfolder' : 'Create folder'}
        onSubmit={handleCreateFolder}
        onClose={() => setNewFolderModal({ open: false, parentId: null })}
      />

      <NameDialog
        open={Boolean(renamingFolder)}
        title="Rename folder"
        label="Folder name"
        initialValue={renamingFolder?.name || ''}
        submitLabel="Save name"
        onSubmit={handleRenameFolder}
        onClose={() => setRenamingFolder(null)}
      />

      <NameDialog
        open={Boolean(renamingFile)}
        title="Rename file"
        label="File name"
        initialValue={renamingFile?.name || ''}
        submitLabel="Save name"
        onSubmit={handleRenameFile}
        onClose={() => setRenamingFile(null)}
      />

      <NewTextNoteDialog
        open={newNoteOpen}
        folderLabel={currentFolder ? currentFolder.name : 'Home'}
        onSubmit={handleCreateTextNote}
        onClose={() => setNewNoteOpen(false)}
      />

      <MoveItemsDialog
        open={Boolean(moveDialog)}
        folders={folders}
        movingFolderIds={moveDialog?.folderIds || []}
        currentFolderId={currentFolderId}
        itemSummary={
          moveDialog
            ? `Moving ${moveDialog.folderIds.length + moveDialog.fileIds.length} ${
                moveDialog.folderIds.length + moveDialog.fileIds.length === 1 ? 'item' : 'items'
              }`
            : ''
        }
        onMove={handleMoveConfirm}
        onClose={() => setMoveDialog(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteDialog)}
        title={deleteDialog?.title || 'Delete items?'}
        description={deleteDialog?.description || ''}
        confirmLabel={deleteDialog?.clearAll ? 'Clear all' : 'Delete'}
        onConfirm={handleDeleteConfirm}
        onClose={() => setDeleteDialog(null)}
      />

      <ShareStudioModal
        open={shareModal.open}
        folders={folders}
        files={files}
        currentFolderId={currentFolderId}
        focusedFolderId={shareModal.focusedFolderId}
        selectedFileIds={selectedFileIds}
        selectedFolderIds={selectedFolderIds}
        storageInfo={storageInfo}
        onRequestPersist={handleRequestPersist}
        onImportBackup={handleImportBackup}
        onRequestClearAll={() =>
          setDeleteDialog({
            fileIds: [],
            folderIds: [],
            clearAll: true,
            title: 'Clear all local files?',
            description:
              'This permanently removes every folder, photo, video, and text file stored in Memories on this device. Export a backup first if you want to keep a copy.',
          })
        }
        onClose={() => setShareModal({ open: false })}
      />

      <AccountModal
        open={accountModalOpen}
        authRecord={authRecord}
        onAuthUpdated={(record) => {
          setAuthRecord(record);
          if (record) {
            setIsUnlocked(true);
            setSetupSkipped(false);
          } else {
            setIsUnlocked(false);
            setSetupSkipped(true);
          }
        }}
        onLockNow={handleLockVault}
        onClose={() => setAccountModalOpen(false)}
        onNotify={(msg) => showToast(msg)}
      />
    </div>
  );
}
