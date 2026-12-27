import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          compact
            ? 'inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0'
            : 'w-full flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 hover:border-blue-300 hover:bg-blue-50/50 transition-colors whitespace-nowrap'
        }
      >
        {isInstallable ? (
          <Download className="w-4 h-4 text-blue-700 shrink-0" />
        ) : (
          <Smartphone className="w-4 h-4 text-slate-500 shrink-0" />
        )}
        <span>{isInstallable ? 'Install offline app' : 'Open offline on phone'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="install-guide-title" className="text-lg font-semibold text-slate-900">
                  Save app for offline use
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Once added to your home screen, Memories opens without internet and keeps all files strictly on this device.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-w-[40px] min-h-[40px] -mr-2 -mt-2 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-sm text-slate-700">
              {isIOS ? (
                <ol className="space-y-3 list-decimal list-inside">
                  <li>
                    Tap the <strong className="font-semibold text-slate-900">Share</strong> button in Safari.
                  </li>
                  <li>
                    Scroll down and select{' '}
                    <strong className="font-semibold text-slate-900">Add to Home Screen</strong>.
                  </li>
                  <li>
                    Tap <strong className="font-semibold text-slate-900">Add</strong>, then open Memories from your home screen anytime offline.
                  </li>
                </ol>
              ) : isAndroid ? (
                <ol className="space-y-3 list-decimal list-inside">
                  <li>
                    Tap the <strong className="font-semibold text-slate-900">three-dot menu</strong> in Chrome (top right).
                  </li>
                  <li>
                    Select <strong className="font-semibold text-slate-900">Install app</strong> or{' '}
                    <strong className="font-semibold text-slate-900">Add to Home screen</strong>.
                  </li>
                  <li>
                    Open it anytime from your app drawer — no mobile data or Wi-Fi required.
                  </li>
                </ol>
              ) : (
                <ol className="space-y-3 list-decimal list-inside">
                  <li>
                    On <strong className="font-semibold text-slate-900">Android Chrome</strong>, open this site once, tap the menu, and choose{' '}
                    <strong className="font-semibold text-slate-900">Install app</strong>.
                  </li>
                  <li>
                    On <strong className="font-semibold text-slate-900">desktop Chrome or Edge</strong>, click the install icon inside the address bar.
                  </li>
                  <li>
                    To send files to people without the app, use <strong className="font-semibold text-slate-900">Share / Export</strong> to create a single offline HTML gallery file.
                  </li>
                </ol>
              )}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[44px] px-5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
