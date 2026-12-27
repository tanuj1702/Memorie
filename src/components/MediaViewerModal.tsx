import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Pencil,
  Save,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { VaultFile } from '../types/vault';
import { useObjectUrl } from '../hooks/useObjectUrl';
import { formatBytes, formatFileKind, formatShortDate } from '../lib/format';

interface MediaViewerModalProps {
  files: VaultFile[];
  activeIndex: number;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onDownload: (file: VaultFile) => void;
  onDelete: (file: VaultFile) => void;
  onSaveText: (fileId: string, content: string) => Promise<void>;
}

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({
  files,
  activeIndex,
  onClose,
  onNavigate,
  onDownload,
  onDelete,
  onSaveText,
}) => {
  const file = files[activeIndex];
  const [zoomed, setZoomed] = useState(false);
  const [textContent, setTextContent] = useState('');
  const [originalText, setOriginalText] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const touchStartX = useRef<number | null>(null);

  const objectUrl = useObjectUrl(file && file.kind !== 'text' ? file.blob : null);

  useEffect(() => {
    setZoomed(false);
    setIsEditing(false);
    setCopied(false);
    if (!file || file.kind !== 'text') {
      setTextContent('');
      setOriginalText('');
      return;
    }
    let cancelled = false;
    file.blob
      .text()
      .then((txt) => {
        if (!cancelled) {
          setTextContent(txt);
          setOriginalText(txt);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTextContent('');
          setOriginalText('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (isEditing && e.key !== 'Escape') return;
      if (e.key === 'Escape') {
        if (isEditing) {
          setIsEditing(false);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft' && files.length > 1) {
        onNavigate((activeIndex - 1 + files.length) % files.length);
      } else if (e.key === 'ArrowRight' && files.length > 1) {
        onNavigate((activeIndex + 1) % files.length);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeIndex, files.length, isEditing, onClose, onNavigate]);

  if (!file) return null;

  const hasUnsaved = isEditing && textContent !== originalText;

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSaveText(file.id, textContent);
      setOriginalText(textContent);
      setIsEditing(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors offline/http
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (zoomed || isEditing || e.touches.length !== 1) return;
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || files.length <= 1 || zoomed || isEditing) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) > 55) {
      if (dx > 0) {
        onNavigate((activeIndex - 1 + files.length) % files.length);
      } else {
        onNavigate((activeIndex + 1) % files.length);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#1E1116] text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
    >
      {/* Top viewer bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 pt-safe shrink-0">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-white truncate">{file.name}</h2>
          <p className="text-xs text-slate-400 tabular-nums truncate mt-0.5">
            {formatFileKind(file.kind)} · {formatBytes(file.size)} · {formatShortDate(file.updatedAt)} ·{' '}
            {activeIndex + 1} of {files.length}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {file.kind === 'image' && (
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="min-w-[40px] min-h-[40px] px-2.5 inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
              title={zoomed ? 'Zoom out' : 'Zoom in'}
            >
              {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
            </button>
          )}

          {file.kind === 'text' && !isEditing && (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="min-w-[40px] min-h-[40px] px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
                aria-label="Copy text"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="min-w-[40px] min-h-[40px] px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors"
                aria-label="Edit text file"
              >
                <Pencil className="w-4 h-4" />
                <span className="hidden sm:inline">Edit</span>
              </button>
            </>
          )}

          {file.kind === 'text' && isEditing && (
            <>
              <button
                type="button"
                onClick={() => {
                  setTextContent(originalText);
                  setIsEditing(false);
                }}
                className="min-h-[40px] px-3 inline-flex items-center rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving || !hasUnsaved}
                className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'Saving...' : 'Save'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onDownload(file)}
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            aria-label="Download file"
            title="Download to device"
          >
            <Download className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onDelete(file)}
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-red-600/80 text-white transition-colors"
            aria-label="Delete file"
            title="Delete"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            aria-label="Close viewer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Stage */}
      <div
        className="relative flex-1 min-h-0 flex items-center justify-center p-4 sm:p-6 overflow-auto"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {files.length > 1 && !isEditing && (
          <>
            <button
              type="button"
              onClick={() => onNavigate((activeIndex - 1 + files.length) % files.length)}
              className="hidden sm:flex fixed left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-slate-900/80 border border-white/15 text-white items-center justify-center hover:bg-slate-800 transition-colors z-10"
              aria-label="Previous file"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate((activeIndex + 1) % files.length)}
              className="hidden sm:flex fixed right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-slate-900/80 border border-white/15 text-white items-center justify-center hover:bg-slate-800 transition-colors z-10"
              aria-label="Next file"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}

        {file.kind === 'image' && objectUrl && (
          <img
            src={objectUrl}
            alt={file.name}
            referrerPolicy="no-referrer"
            onClick={() => setZoomed((z) => !z)}
            className={`max-w-full max-h-full object-contain rounded-lg select-none transition-transform duration-200 ${
              zoomed ? 'scale-175 cursor-zoom-out' : 'cursor-zoom-in'
            }`}
          />
        )}

        {file.kind === 'video' && objectUrl && (
          <video
            key={file.id}
            src={objectUrl}
            controls
            playsInline
            autoPlay
            className="max-w-full max-h-full rounded-xl bg-black shadow-2xl"
          />
        )}

        {file.kind === 'text' && (
          <div className="w-full max-w-3xl h-full max-h-[82vh] bg-white text-slate-900 rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            {isEditing ? (
              <textarea
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                autoFocus
                className="w-full h-full p-5 sm:p-6 font-mono text-sm leading-relaxed text-slate-900 resize-none focus:outline-none"
                placeholder="Write text content..."
              />
            ) : (
              <div className="w-full h-full overflow-auto p-5 sm:p-6">
                <pre className="font-mono text-sm leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
                  {textContent || 'This text file is empty. Tap Edit to add content.'}
                </pre>
              </div>
            )}
          </div>
        )}

        {file.kind === 'other' && (
          <div className="max-w-md rounded-2xl bg-slate-900 border border-white/10 p-8 text-center">
            <p className="text-base font-medium text-white">{file.name}</p>
            <p className="mt-2 text-sm text-slate-400">
              Preview is not available for this file format. Download it to open with another app on your device.
            </p>
            <button
              type="button"
              onClick={() => onDownload(file)}
              className="mt-5 inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Download file</span>
            </button>
          </div>
        )}
      </div>

      {/* Mobile bottom prev/next controls */}
      {files.length > 1 && !isEditing && (
        <div className="flex sm:hidden items-center justify-between px-4 py-2.5 border-t border-white/10 pb-safe">
          <button
            type="button"
            onClick={() => onNavigate((activeIndex - 1 + files.length) % files.length)}
            className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg bg-white/10 text-sm font-medium text-white"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>
          <span className="text-xs text-slate-400 tabular-nums">
            {activeIndex + 1} / {files.length}
          </span>
          <button
            type="button"
            onClick={() => onNavigate((activeIndex + 1) % files.length)}
            className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg bg-white/10 text-sm font-medium text-white"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
