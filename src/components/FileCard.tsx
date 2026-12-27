import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  File,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  FolderUp,
  MoreVertical,
  Pencil,
  Play,
  Trash2,
} from 'lucide-react';
import type { VaultFile, VaultFolder } from '../types/vault';
import { useObjectUrl } from '../hooks/useObjectUrl';
import { formatBytes, formatFileKind, formatShortDate } from '../lib/format';

interface FolderItemProps {
  folder: VaultFolder;
  fileCount: number;
  subfolderCount: number;
  totalSize: number;
  viewMode: 'grid' | 'list';
  selected: boolean;
  selectionMode: boolean;
  onOpen: (folder: VaultFolder) => void;
  onToggleSelect: (folderId: string) => void;
  onRename: (folder: VaultFolder) => void;
  onMove: (folder: VaultFolder) => void;
  onShareFolder: (folder: VaultFolder) => void;
  onCreateSubfolder: (folder: VaultFolder) => void;
  onUploadIntoFolder: (folder: VaultFolder) => void;
  onDelete: (folder: VaultFolder) => void;
}

export const FolderItem: React.FC<FolderItemProps> = ({
  folder,
  fileCount,
  subfolderCount,
  totalSize,
  viewMode,
  selected,
  selectionMode,
  onOpen,
  onToggleSelect,
  onRename,
  onMove,
  onShareFolder,
  onCreateSubfolder,
  onUploadIntoFolder,
  onDelete,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  const countLabel =
    fileCount === 0 && subfolderCount === 0
      ? 'Empty'
      : [
          subfolderCount > 0 ? `${subfolderCount} ${subfolderCount === 1 ? 'folder' : 'folders'}` : null,
          fileCount > 0 ? `${fileCount} ${fileCount === 1 ? 'file' : 'files'}` : null,
          totalSize > 0 ? formatBytes(totalSize) : null,
        ]
          .filter(Boolean)
          .join(' · ');

  const handlePrimaryClick = () => {
    if (selectionMode) {
      onToggleSelect(folder.id);
    } else {
      onOpen(folder);
    }
  };

  if (viewMode === 'list') {
    return (
      <div
        className={`group relative flex items-center gap-3 px-3 sm:px-4 min-h-[60px] border-b border-slate-100 last:border-b-0 transition-colors ${
          selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
        }`}
      >
        <button
          type="button"
          onClick={() => onToggleSelect(folder.id)}
          aria-label={`Select folder ${folder.name}`}
          className={`w-6 h-6 min-w-[24px] rounded-md border flex items-center justify-center transition-colors shrink-0 ${
            selected
              ? 'bg-blue-700 border-blue-700 text-white'
              : 'border-slate-300 bg-white text-transparent hover:border-blue-500'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={handlePrimaryClick}
          className="flex items-center gap-3 flex-1 min-w-0 py-2.5 text-left"
        >
          <span className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <Folder className="w-5 h-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900 truncate">
              {folder.name}
            </span>
            <span className="block text-xs text-slate-500 tabular-nums truncate">
              Folder · {countLabel}
            </span>
          </span>
        </button>

        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 transition-colors"
            aria-label={`Folder actions for ${folder.name}`}
          >
            <MoreVertical className="w-4 h-4" />
          </button>
          {menuOpen && (
            <FolderMenu
              onCreateSubfolder={() => {
                setMenuOpen(false);
                onCreateSubfolder(folder);
              }}
              onUploadIntoFolder={() => {
                setMenuOpen(false);
                onUploadIntoFolder(folder);
              }}
              onShare={() => {
                setMenuOpen(false);
                onShareFolder(folder);
              }}
              onRename={() => {
                setMenuOpen(false);
                onRename(folder);
              }}
              onMove={() => {
                setMenuOpen(false);
                onMove(folder);
              }}
              onDelete={() => {
                setMenuOpen(false);
                onDelete(folder);
              }}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`group relative rounded-xl bg-white border transition-colors ${
        selected ? 'border-blue-600 ring-1 ring-blue-600' : 'border-slate-200 hover:border-blue-300'
      }`}
    >
      <div className="flex items-center gap-2 p-3.5">
        <button
          type="button"
          onClick={handlePrimaryClick}
          className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[44px]"
        >
          <span className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <Folder className="w-5 h-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900 truncate">
              {folder.name}
            </span>
            <span className="block text-xs text-slate-500 tabular-nums truncate mt-0.5">
              {countLabel}
            </span>
          </span>
        </button>

        <div className="flex items-center shrink-0" ref={menuRef}>
          {(selectionMode || selected) && (
            <button
              type="button"
              onClick={() => onToggleSelect(folder.id)}
              aria-label={`Select folder ${folder.name}`}
              className={`w-6 h-6 rounded-md border flex items-center justify-center transition-colors mr-1 ${
                selected
                  ? 'bg-blue-700 border-blue-700 text-white'
                  : 'border-slate-300 bg-white text-transparent'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors"
              aria-label={`Folder actions for ${folder.name}`}
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {menuOpen && (
              <FolderMenu
                onCreateSubfolder={() => {
                  setMenuOpen(false);
                  onCreateSubfolder(folder);
                }}
                onUploadIntoFolder={() => {
                  setMenuOpen(false);
                  onUploadIntoFolder(folder);
                }}
                onShare={() => {
                  setMenuOpen(false);
                  onShareFolder(folder);
                }}
                onRename={() => {
                  setMenuOpen(false);
                  onRename(folder);
                }}
                onMove={() => {
                  setMenuOpen(false);
                  onMove(folder);
                }}
                onDelete={() => {
                  setMenuOpen(false);
                  onDelete(folder);
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const FolderMenu: React.FC<{
  onCreateSubfolder: () => void;
  onUploadIntoFolder: () => void;
  onShare: () => void;
  onRename: () => void;
  onMove: () => void;
  onDelete: () => void;
}> = ({ onCreateSubfolder, onUploadIntoFolder, onShare, onRename, onMove, onDelete }) => (
  <div className="absolute right-0 top-full mt-1 w-48 rounded-xl bg-white border border-slate-200 shadow-lg py-1.5 z-30">
    <button
      type="button"
      onClick={onCreateSubfolder}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left"
    >
      <FolderPlus className="w-4 h-4 text-blue-700" />
      <span>New subfolder</span>
    </button>
    <button
      type="button"
      onClick={onUploadIntoFolder}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left"
    >
      <FolderUp className="w-4 h-4 text-slate-400" />
      <span>Upload folder here</span>
    </button>
    <div className="my-1 border-t border-slate-100" />
    <button
      type="button"
      onClick={onShare}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left"
    >
      <Download className="w-4 h-4 text-slate-400" />
      <span>Share / Export</span>
    </button>
    <button
      type="button"
      onClick={onRename}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left"
    >
      <Pencil className="w-4 h-4 text-slate-400" />
      <span>Rename</span>
    </button>
    <button
      type="button"
      onClick={onMove}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left"
    >
      <FolderInput className="w-4 h-4 text-slate-400" />
      <span>Move to...</span>
    </button>
    <div className="my-1 border-t border-slate-100" />
    <button
      type="button"
      onClick={onDelete}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-red-600 hover:bg-red-50 text-left"
    >
      <Trash2 className="w-4 h-4" />
      <span>Delete</span>
    </button>
  </div>
);

interface FileItemProps {
  file: VaultFile;
  folderName?: string;
  showFolderName?: boolean;
  viewMode: 'grid' | 'list';
  selected: boolean;
  selectionMode: boolean;
  onOpen: (file: VaultFile) => void;
  onToggleSelect: (fileId: string) => void;
  onDownload: (file: VaultFile) => void;
  onRename: (file: VaultFile) => void;
  onMove: (file: VaultFile) => void;
  onDelete: (file: VaultFile) => void;
}

export const FileItem: React.FC<FileItemProps> = ({
  file,
  folderName,
  showFolderName,
  viewMode,
  selected,
  selectionMode,
  onOpen,
  onToggleSelect,
  onDownload,
  onRename,
  onMove,
  onDelete,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const previewBlob = file.kind === 'image' ? file.thumbnailBlob || file.blob : null;
  const imageUrl = useObjectUrl(previewBlob);
  const videoUrl = useObjectUrl(file.kind === 'video' ? file.blob : null);

  useEffect(() => {
    setImgFailed(false);
  }, [file.id, imageUrl]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  const metadata = [
    formatFileKind(file.kind),
    formatBytes(file.size),
    formatShortDate(file.updatedAt),
    showFolderName && folderName ? folderName : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const handlePrimaryClick = () => {
    if (selectionMode) {
      onToggleSelect(file.id);
    } else {
      onOpen(file);
    }
  };

  const renderThumb = (isSmall: boolean) => {
    if (file.kind === 'image' && imageUrl && !imgFailed) {
      return (
        <img
          src={imageUrl}
          alt={file.name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      );
    }
    if (file.kind === 'video' && videoUrl) {
      return (
        <div className="relative w-full h-full bg-slate-900">
          <video
            src={videoUrl}
            preload="metadata"
            muted
            playsInline
            className="w-full h-full object-cover opacity-90"
          />
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/25">
            <span
              className={`${
                isSmall ? 'w-7 h-7' : 'w-11 h-11'
              } rounded-full bg-slate-950/75 text-white flex items-center justify-center`}
            >
              <Play className={isSmall ? 'w-3.5 h-3.5 fill-white ml-0.5' : 'w-5 h-5 fill-white ml-0.5'} />
            </span>
          </div>
        </div>
      );
    }
    if (file.kind === 'text') {
      if (isSmall) {
        return (
          <div className="w-full h-full bg-slate-100 text-slate-500 flex items-center justify-center">
            <FileText className="w-5 h-5" />
          </div>
        );
      }
      return (
        <div className="w-full h-full bg-[#FDF6F7] p-3.5 text-left overflow-hidden flex flex-col justify-start">
          <p className="font-mono text-[11px] leading-[1.55] text-slate-600 whitespace-pre-wrap break-words line-clamp-6">
            {file.textPreview || 'Empty text file — tap to write.'}
          </p>
        </div>
      );
    }
    return (
      <div className="w-full h-full bg-slate-100 text-slate-400 flex items-center justify-center">
        <File className={isSmall ? 'w-5 h-5' : 'w-8 h-8'} />
      </div>
    );
  };

  if (viewMode === 'list') {
    return (
      <div
        className={`group relative flex items-center gap-3 px-3 sm:px-4 min-h-[64px] border-b border-slate-100 last:border-b-0 transition-colors ${
          selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
        }`}
      >
        <button
          type="button"
          onClick={() => onToggleSelect(file.id)}
          aria-label={`Select ${file.name}`}
          className={`w-6 h-6 min-w-[24px] rounded-md border flex items-center justify-center transition-colors shrink-0 ${
            selected
              ? 'bg-blue-700 border-blue-700 text-white'
              : 'border-slate-300 bg-white text-transparent hover:border-blue-500'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={handlePrimaryClick}
          className="flex items-center gap-3 flex-1 min-w-0 py-2 text-left"
        >
          <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 shrink-0 border border-slate-200/70">
            {renderThumb(true)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-900 truncate">{file.name}</p>
            <p className="text-xs text-slate-500 tabular-nums truncate mt-0.5">{metadata}</p>
          </div>
        </button>

        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 transition-colors"
            aria-label={`Actions for ${file.name}`}
          >
            <MoreVertical className="w-4 h-4" />
          </button>
          {menuOpen && (
            <FileMenu
              onDownload={() => {
                setMenuOpen(false);
                onDownload(file);
              }}
              onRename={() => {
                setMenuOpen(false);
                onRename(file);
              }}
              onMove={() => {
                setMenuOpen(false);
                onMove(file);
              }}
              onDelete={() => {
                setMenuOpen(false);
                onDelete(file);
              }}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`group relative rounded-xl bg-white border overflow-visible flex flex-col transition-colors ${
        selected ? 'border-blue-600 ring-1 ring-blue-600' : 'border-slate-200 hover:border-blue-300'
      }`}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-t-[11px] bg-slate-100 border-b border-slate-100">
        <button
          type="button"
          onClick={handlePrimaryClick}
          className="block w-full h-full focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
          aria-label={`Open ${file.name}`}
        >
          {renderThumb(false)}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect(file.id);
          }}
          aria-label={`Select ${file.name}`}
          className={`absolute top-2.5 left-2.5 w-7 h-7 rounded-lg border flex items-center justify-center transition-all ${
            selected
              ? 'bg-blue-700 border-blue-700 text-white opacity-100'
              : selectionMode
              ? 'bg-white/95 border-slate-300 text-transparent opacity-100'
              : 'bg-white/90 border-slate-300 text-transparent opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          }`}
        >
          <Check className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-start justify-between gap-1.5 px-3 py-2.5">
        <button
          type="button"
          onClick={handlePrimaryClick}
          className="min-w-0 flex-1 text-left"
        >
          <p className="text-sm font-medium text-slate-900 truncate">{file.name}</p>
          <p className="text-xs text-slate-500 tabular-nums truncate mt-0.5">{metadata}</p>
        </button>

        <div className="relative shrink-0 -mr-1.5" ref={menuRef}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((prev) => !prev);
            }}
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors"
            aria-label={`Actions for ${file.name}`}
          >
            <MoreVertical className="w-4 h-4" />
          </button>
          {menuOpen && (
            <FileMenu
              onDownload={() => {
                setMenuOpen(false);
                onDownload(file);
              }}
              onRename={() => {
                setMenuOpen(false);
                onRename(file);
              }}
              onMove={() => {
                setMenuOpen(false);
                onMove(file);
              }}
              onDelete={() => {
                setMenuOpen(false);
                onDelete(file);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};

const FileMenu: React.FC<{
  onDownload: () => void;
  onRename: () => void;
  onMove: () => void;
  onDelete: () => void;
}> = ({ onDownload, onRename, onMove, onDelete }) => (
  <div className="absolute right-0 top-full mt-1 w-40 rounded-xl bg-white border border-slate-200 shadow-lg py-1.5 z-30">
    <button
      type="button"
      onClick={onDownload}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left"
    >
      <Download className="w-4 h-4 text-slate-400" />
      <span>Download</span>
    </button>
    <button
      type="button"
      onClick={onRename}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left"
    >
      <Pencil className="w-4 h-4 text-slate-400" />
      <span>Rename</span>
    </button>
    <button
      type="button"
      onClick={onMove}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left"
    >
      <FolderInput className="w-4 h-4 text-slate-400" />
      <span>Move to...</span>
    </button>
    <div className="my-1 border-t border-slate-100" />
    <button
      type="button"
      onClick={onDelete}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-red-600 hover:bg-red-50 text-left"
    >
      <Trash2 className="w-4 h-4" />
      <span>Delete</span>
    </button>
  </div>
);
