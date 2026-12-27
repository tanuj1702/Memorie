import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FileCode2,
  FolderOutput,
  HardDrive,
  Share2,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { ShareScope, StorageEstimateInfo, VaultFile, VaultFolder } from '../types/vault';
import { formatBytes, getDescendantFolderIds } from '../lib/format';
import {
  buildBackupBlob,
  buildStandaloneHtmlBlob,
  buildZipBlob,
  canShareFiles,
  downloadBlob,
  isDirectoryPickerSupported,
  parseBackupFile,
  saveToDeviceDirectory,
  shareGeneratedFile,
} from '../lib/exporter';
import { PWAInstallButton } from './PWAInstallButton';

interface ShareStudioModalProps {
  open: boolean;
  folders: VaultFolder[];
  files: VaultFile[];
  currentFolderId: string | null;
  focusedFolderId?: string | null;
  selectedFileIds: string[];
  selectedFolderIds: string[];
  storageInfo: StorageEstimateInfo;
  onRequestPersist: () => Promise<boolean>;
  onImportBackup: (folders: VaultFolder[], files: VaultFile[]) => Promise<void>;
  onRequestClearAll: () => void;
  onClose: () => void;
}

export const ShareStudioModal: React.FC<ShareStudioModalProps> = ({
  open,
  folders,
  files,
  currentFolderId,
  focusedFolderId,
  selectedFileIds,
  selectedFolderIds,
  storageInfo,
  onRequestPersist,
  onImportBackup,
  onRequestClearAll,
  onClose,
}) => {
  const hasSelection = selectedFileIds.length > 0 || selectedFolderIds.length > 0;
  const activeContextFolderId = focusedFolderId !== undefined ? focusedFolderId : currentFolderId;

  const [scope, setScope] = useState<ShareScope>('all');
  const [title, setTitle] = useState('My Shared Folder');
  const [note, setNote] = useState('');
  const [includeDownloadButtons, setIncludeDownloadButtons] = useState(true);
  const [includeFolderTree, setIncludeFolderTree] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [persisting, setPersisting] = useState(false);

  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    setBusy(null);
    setProgress(0);
    if (focusedFolderId) {
      setScope('current');
      const f = folders.find((x) => x.id === focusedFolderId);
      setTitle(f ? f.name : 'Shared Folder');
    } else if (hasSelection) {
      setScope('selected');
      setTitle('Selected Files');
    } else if (currentFolderId) {
      setScope('current');
      const f = folders.find((x) => x.id === currentFolderId);
      setTitle(f ? f.name : 'Shared Folder');
    } else {
      setScope('all');
      setTitle('My Memories');
    }
  }, [open, focusedFolderId, currentFolderId, hasSelection, folders]);

  const scopedData = useMemo(() => {
    if (scope === 'all') {
      return { folders, files };
    }
    if (scope === 'current') {
      const targetId = activeContextFolderId;
      if (!targetId) return { folders, files };
      const desc = getDescendantFolderIds(folders, targetId);
      // Exclude targetId itself from exported top-level folder wrapper if we want direct browse
      const innerFolders = folders
        .filter((f) => desc.has(f.id) && f.id !== targetId)
        .map((f) => (f.parentId === targetId ? { ...f, parentId: null } : f));
      const innerFiles = files
        .filter((f) => f.folderId && desc.has(f.folderId))
        .map((f) => (f.folderId === targetId ? { ...f, folderId: null } : f));
      return { folders: innerFolders, files: innerFiles };
    }
    // selected scope
    const includedFolderIds = new Set<string>();
    for (const fid of selectedFolderIds) {
      getDescendantFolderIds(folders, fid).forEach((d) => includedFolderIds.add(d));
    }
    const selFileSet = new Set(selectedFileIds);
    const outFolders = folders
      .filter((f) => includedFolderIds.has(f.id))
      .map((f) =>
        f.parentId && includedFolderIds.has(f.parentId) ? f : { ...f, parentId: null }
      );
    const outFiles = files
      .filter((f) => selFileSet.has(f.id) || (f.folderId && includedFolderIds.has(f.folderId)))
      .map((f) =>
        f.folderId && includedFolderIds.has(f.folderId) ? f : { ...f, folderId: null }
      );
    return { folders: outFolders, files: outFiles };
  }, [scope, folders, files, activeContextFolderId, selectedFileIds, selectedFolderIds]);

  const stats = useMemo(() => {
    const photos = scopedData.files.filter((f) => f.kind === 'image').length;
    const videos = scopedData.files.filter((f) => f.kind === 'video').length;
    const texts = scopedData.files.filter((f) => f.kind === 'text').length;
    const totalBytes = scopedData.files.reduce((sum, f) => sum + f.size, 0);
    return {
      folders: scopedData.folders.length,
      files: scopedData.files.length,
      photos,
      videos,
      texts,
      totalBytes,
    };
  }, [scopedData]);

  if (!open) return null;

  const isLargeForHtml = stats.totalBytes > 60 * 1024 * 1024;
  const dirPickerAvailable = isDirectoryPickerSupported();
  const webShareAvailable = canShareFiles();

  const handleExportHtml = async (shareInstead: boolean) => {
    if (scopedData.files.length === 0) return;
    setFeedback(null);
    setBusy(shareInstead ? 'Preparing share file...' : 'Building offline HTML...');
    setProgress(5);
    try {
      const { blob, filename } = await buildStandaloneHtmlBlob(
        scopedData.folders,
        scopedData.files,
        {
          title,
          note,
          includeDownloadButtons,
          includeFolderTree,
        },
        (pct, label) => {
          setProgress(pct);
          setBusy(label);
        }
      );

      if (shareInstead) {
        const result = await shareGeneratedFile(
          blob,
          filename,
          title || 'Shared Folder',
          note || 'Open this file offline to view the shared photos, videos, and notes.'
        );
        if (result === 'shared') {
          setFeedback({ kind: 'ok', text: `Shared ${filename} using your device.` });
        } else if (result === 'downloaded') {
          setFeedback({ kind: 'ok', text: `Downloaded ${filename}. You can send it via WhatsApp, Bluetooth, or Quick Share.` });
        }
      } else {
        downloadBlob(blob, filename);
        setFeedback({ kind: 'ok', text: `Saved ${filename} (${formatBytes(blob.size)}). Opens offline with only these files.` });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to build offline gallery file.',
      });
    } finally {
      setBusy(null);
      setProgress(0);
    }
  };

  const handleExportZip = async () => {
    if (scopedData.files.length === 0 && scopedData.folders.length === 0) return;
    setFeedback(null);
    setBusy('Creating ZIP archive...');
    setProgress(5);
    try {
      const { blob, filename } = await buildZipBlob(
        scopedData.folders,
        scopedData.files,
        title,
        (pct, label) => {
          setProgress(pct);
          setBusy(label);
        }
      );
      downloadBlob(blob, filename);
      setFeedback({ kind: 'ok', text: `Saved ${filename} (${formatBytes(blob.size)}) with all folders preserved.` });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to create ZIP archive.',
      });
    } finally {
      setBusy(null);
      setProgress(0);
    }
  };

  const handleSaveToDeviceFolder = async () => {
    setFeedback(null);
    setBusy('Choose a folder on your device...');
    try {
      const savedCount = await saveToDeviceDirectory(
        scopedData.folders,
        scopedData.files,
        (pct, label) => {
          setProgress(pct);
          setBusy(label);
        }
      );
      setFeedback({ kind: 'ok', text: `Saved ${savedCount} files directly into your chosen folder.` });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setFeedback(null);
      } else {
        setFeedback({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Could not write to device folder.',
        });
      }
    } finally {
      setBusy(null);
      setProgress(0);
    }
  };

  const handleExportBackup = async () => {
    setFeedback(null);
    setBusy('Creating backup file...');
    setProgress(5);
    try {
      const { blob, filename } = await buildBackupBlob(
        scopedData.folders,
        scopedData.files,
        title,
        (pct, label) => {
          setProgress(pct);
          setBusy(label);
        }
      );
      downloadBlob(blob, filename);
      setFeedback({ kind: 'ok', text: `Backup saved as ${filename}. Import it on another device anytime.` });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to create backup.',
      });
    } finally {
      setBusy(null);
      setProgress(0);
    }
  };

  const handleDownloadOfflineApp = async () => {
    setFeedback(null);
    setBusy('Downloading Memories-Offline.html...');
    setProgress(35);
    try {
      const response = await fetch(`./Memories-Offline.html?dl=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error('Offline app file is unavailable right now. Please try again after refreshing.');
      }
      const htmlText = await response.text();
      if (!htmlText.includes('name="memories-standalone"') || htmlText.length < 50000) {
        throw new Error(
          'Your browser returned a cached page instead of the standalone offline app. Please hard-refresh (Ctrl+Shift+R) and click Download again.'
        );
      }
      const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
      setProgress(95);
      downloadBlob(blob, 'Memories-Offline.html');
      setFeedback({
        kind: 'ok',
        text: `Downloaded Memories-Offline.html (${formatBytes(blob.size)}). Double-click it on your PC to open Memories offline.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not download Memories-Offline.html.',
      });
    } finally {
      setBusy(null);
      setProgress(0);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setBusy('Importing backup into device storage...');
    try {
      const imported = await parseBackupFile(file);
      await onImportBackup(imported.folders, imported.files);
      setFeedback({
        kind: 'ok',
        text: `Imported ${imported.folders.length} folders and ${imported.files.length} files to this device.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not import backup file.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handlePersist = async () => {
    setPersisting(true);
    try {
      const ok = await onRequestPersist();
      setFeedback({
        kind: ok ? 'ok' : 'error',
        text: ok
          ? 'Device storage is now locked as persistent so your browser keeps these files safe.'
          : 'Your browser declined persistent storage. Installing the app to your home screen helps preserve local files.',
      });
    } finally {
      setPersisting(false);
    }
  };

  const summaryParts = [
    stats.folders > 0 ? `${stats.folders} ${stats.folders === 1 ? 'folder' : 'folders'}` : null,
    stats.photos > 0 ? `${stats.photos} ${stats.photos === 1 ? 'photo' : 'photos'}` : null,
    stats.videos > 0 ? `${stats.videos} ${stats.videos === 1 ? 'video' : 'videos'}` : null,
    stats.texts > 0 ? `${stats.texts} ${stats.texts === 1 ? 'text file' : 'text files'}` : null,
    formatBytes(stats.totalBytes),
  ].filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-studio-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col max-h-[92vh]"
      >
        {/* Handle bar on mobile */}
        <div className="sm:hidden flex justify-center pt-2.5">
          <div className="w-10 h-1.5 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-4 pb-4 border-b border-slate-100 shrink-0">
          <div>
            <h2 id="share-studio-title" className="text-lg font-semibold text-slate-900">
              Share & save locally
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Package only the files you uploaded into an offline file you can send anywhere.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
          {/* Scope selection */}
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-2">
              What to include
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`min-h-[40px] px-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  scope === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All files
              </button>
              <button
                type="button"
                disabled={!activeContextFolderId}
                onClick={() => setScope('current')}
                className={`min-h-[40px] px-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                  scope === 'current' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                This folder
              </button>
              <button
                type="button"
                disabled={!hasSelection}
                onClick={() => setScope('selected')}
                className={`min-h-[40px] px-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                  scope === 'selected' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Selected
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500 tabular-nums">
              {stats.files === 0 && stats.folders === 0
                ? 'No uploaded items in this selection yet.'
                : summaryParts.join(' · ')}
            </p>
          </div>

          {/* Title & note */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block text-sm font-medium text-slate-700">
              Title shown to recipients
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Family Trip Photos"
                className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Optional message
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Here are the photos and notes"
                className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2.5 text-sm text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeFolderTree}
                onChange={(e) => setIncludeFolderTree(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Keep folder layout</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDownloadButtons}
                onChange={(e) => setIncludeDownloadButtons(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Allow recipients to save individual files</span>
            </label>
          </div>

          {isLargeForHtml && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                This selection is {formatBytes(stats.totalBytes)}. Large single-file HTML galleries can be slow on older Android phones — consider using{' '}
                <strong>Download ZIP</strong> or sharing one folder at a time.
              </span>
            </div>
          )}

          {/* Export action buttons */}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={Boolean(busy) || stats.files === 0}
              onClick={() => handleExportHtml(false)}
              className="w-full flex items-center justify-between gap-3 p-4 rounded-xl bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-45 transition-colors text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <FileCode2 className="w-5 h-5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold">Download offline gallery (.html)</p>
                  <p className="text-xs text-blue-100 mt-0.5">
                    One self-contained view-only file. Opens on any phone without internet or an app.
                  </p>
                </div>
              </div>
              <Download className="w-4 h-4 shrink-0" />
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {webShareAvailable && (
                <button
                  type="button"
                  disabled={Boolean(busy) || stats.files === 0}
                  onClick={() => handleExportHtml(true)}
                  className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50 disabled:opacity-45 transition-colors text-left"
                >
                  <Share2 className="w-5 h-5 text-blue-700 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">Share via phone</p>
                    <p className="text-xs text-slate-500">WhatsApp, Quick Share, Bluetooth</p>
                  </div>
                </button>
              )}

              <button
                type="button"
                disabled={Boolean(busy) || (stats.files === 0 && stats.folders === 0)}
                onClick={handleExportZip}
                className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50 disabled:opacity-45 transition-colors text-left"
              >
                <Archive className="w-5 h-5 text-slate-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">Download ZIP archive</p>
                  <p className="text-xs text-slate-500">Folders, files &amp; clickable index.html</p>
                </div>
              </button>

              {window.location.protocol !== 'file:' && (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={handleDownloadOfflineApp}
                  className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50 disabled:opacity-45 transition-colors text-left"
                >
                  <FileCode2 className="w-5 h-5 text-blue-700 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">Download PC offline app</p>
                    <p className="text-xs text-slate-500">Single file · double-click to open</p>
                  </div>
                </button>
              )}

              {dirPickerAvailable && (
                <button
                  type="button"
                  disabled={Boolean(busy) || (stats.files === 0 && stats.folders === 0)}
                  onClick={handleSaveToDeviceFolder}
                  className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50 disabled:opacity-45 transition-colors text-left"
                >
                  <FolderOutput className="w-5 h-5 text-slate-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">Save to device folder</p>
                    <p className="text-xs text-slate-500">Write real files onto storage</p>
                  </div>
                </button>
              )}

              <button
                type="button"
                disabled={Boolean(busy) || (stats.files === 0 && stats.folders === 0)}
                onClick={handleExportBackup}
                className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50 disabled:opacity-45 transition-colors text-left"
              >
                <Download className="w-5 h-5 text-slate-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">Export backup file</p>
                  <p className="text-xs text-slate-500">Move vault to another device</p>
                </div>
              </button>

              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => importInputRef.current?.click()}
                className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50 disabled:opacity-45 transition-colors text-left"
              >
                <Upload className="w-5 h-5 text-slate-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">Import backup file</p>
                  <p className="text-xs text-slate-500">Restore a .memories.json file</p>
                </div>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </div>

          {/* Progress & Feedback */}
          {busy && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-2">
                <span className="truncate">{busy}</span>
                <span className="tabular-nums">{progress}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-blue-700 transition-all duration-150"
                  style={{ width: `${Math.max(progress, 8)}%` }}
                />
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`flex items-start gap-2.5 rounded-xl p-3.5 text-sm border ${
                feedback.kind === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {feedback.kind === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Device storage & Android offline section */}
          <div className="border-t border-slate-100 pt-5 space-y-4">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="flex items-start gap-3">
                <HardDrive className="w-5 h-5 text-slate-500 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-900">Stored strictly on this device</p>
                  <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {formatBytes(storageInfo.usedBytes)} used
                    {storageInfo.quotaBytes > 0 ? ` · ${formatBytes(storageInfo.quotaBytes)} available` : ''}
                    {storageInfo.persisted ? ' · Persistent storage enabled' : ''}
                  </p>
                </div>
              </div>

              {!storageInfo.persisted && (
                <button
                  type="button"
                  disabled={persisting}
                  onClick={handlePersist}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
                  <span>{persisting ? 'Requesting...' : 'Protect local files'}</span>
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="sm:w-56">
                <PWAInstallButton />
              </div>

              {files.length > 0 || folders.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequestClearAll();
                  }}
                  className="text-xs font-medium text-red-600 hover:text-red-700 min-h-[40px] px-2 text-left sm:text-right"
                >
                  Clear all local files
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
