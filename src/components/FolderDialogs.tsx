import React, { useEffect, useState } from 'react';
import { Folder, X } from 'lucide-react';
import type { VaultFolder } from '../types/vault';
import { getDescendantFolderIds } from '../lib/format';

interface NameDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  label: string;
  initialValue?: string;
  placeholder?: string;
  submitLabel: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
}

export const NameDialog: React.FC<NameDialogProps> = ({
  open,
  title,
  subtitle,
  label,
  initialValue = '',
  placeholder,
  submitLabel,
  onSubmit,
  onClose,
}) => {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <label className="block mt-4 text-sm font-medium text-slate-700">
          {label}
          <input
            type="text"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
          />
        </label>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!value.trim()}
            className="min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 disabled:opacity-40 transition-colors"
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
};

interface NewTextNoteDialogProps {
  open: boolean;
  folderLabel: string;
  onSubmit: (filename: string, content: string) => void;
  onClose: () => void;
}

export const NewTextNoteDialog: React.FC<NewTextNoteDialogProps> = ({
  open,
  folderLabel,
  onSubmit,
  onClose,
}) => {
  const [filename, setFilename] = useState('');
  const [content, setContent] = useState('');

  useEffect(() => {
    if (open) {
      setFilename('');
      setContent('');
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeTitle = filename.trim() || `note-${new Date().toISOString().slice(0, 10)}.txt`;
    onSubmit(safeTitle, content);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 p-6 shadow-xl flex flex-col max-h-[90vh]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">New text file</h3>
            <p className="text-xs text-slate-500 mt-0.5">Saving inside {folderLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <label className="block mt-4 text-sm font-medium text-slate-700">
          File name
          <input
            type="text"
            autoFocus
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            placeholder="trip-notes.txt"
            className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
          />
        </label>

        <label className="block mt-4 text-sm font-medium text-slate-700 flex-1 min-h-0 flex flex-col">
          Content
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write notes, captions, addresses, or instructions..."
            rows={8}
            className="mt-1.5 w-full flex-1 min-h-[160px] p-3.5 rounded-xl border border-slate-200 bg-[#FDF6F7] font-mono text-sm leading-relaxed text-slate-900 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
          />
        </label>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors"
          >
            Save text file
          </button>
        </div>
      </form>
    </div>
  );
};

interface MoveItemsDialogProps {
  open: boolean;
  folders: VaultFolder[];
  movingFolderIds: string[];
  itemSummary: string;
  currentFolderId: string | null;
  onMove: (targetFolderId: string | null) => void;
  onClose: () => void;
}

export const MoveItemsDialog: React.FC<MoveItemsDialogProps> = ({
  open,
  folders,
  movingFolderIds,
  itemSummary,
  currentFolderId,
  onMove,
  onClose,
}) => {
  const [selectedTarget, setSelectedTarget] = useState<string | null>(currentFolderId);

  useEffect(() => {
    if (open) setSelectedTarget(currentFolderId);
  }, [open, currentFolderId]);

  if (!open) return null;

  const disallowed = new Set<string>();
  for (const id of movingFolderIds) {
    getDescendantFolderIds(folders, id).forEach((d) => disallowed.add(d));
  }

  const buildOrderedTree = (parentId: string | null, depth: number): Array<{ folder: VaultFolder; depth: number }> => {
    const children = folders
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name));
    const list: Array<{ folder: VaultFolder; depth: number }> = [];
    for (const child of children) {
      if (disallowed.has(child.id)) continue;
      list.push({ folder: child, depth });
      list.push(...buildOrderedTree(child.id, depth + 1));
    }
    return list;
  };

  const tree = buildOrderedTree(null, 1);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl flex flex-col max-h-[85vh]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Move items</h3>
            <p className="text-xs text-slate-500 mt-0.5">{itemSummary}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72">
          <button
            type="button"
            onClick={() => setSelectedTarget(null)}
            className={`w-full flex items-center gap-2.5 px-3.5 min-h-[48px] text-sm text-left transition-colors ${
              selectedTarget === null
                ? 'bg-blue-50 text-blue-800 font-semibold'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Folder className="w-4 h-4 shrink-0" />
            <span className="truncate">Home (All files)</span>
          </button>

          {tree.map(({ folder, depth }) => (
            <button
              key={folder.id}
              type="button"
              onClick={() => setSelectedTarget(folder.id)}
              style={{ paddingLeft: `${14 + depth * 18}px` }}
              className={`w-full flex items-center gap-2.5 pr-3.5 min-h-[46px] text-sm text-left transition-colors ${
                selectedTarget === folder.id
                  ? 'bg-blue-50 text-blue-800 font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Folder className="w-4 h-4 shrink-0" />
              <span className="truncate">{folder.name}</span>
            </button>
          ))}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onMove(selectedTarget)}
            className="min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors"
          >
            Move here
          </button>
        </div>
      </div>
    </div>
  );
};

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  destructive = true,
  onConfirm,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl"
      >
        <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[44px] px-5 rounded-xl text-sm font-medium text-white transition-colors ${
              destructive ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
