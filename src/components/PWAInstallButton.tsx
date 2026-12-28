import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        onClick={install}
        title="Install CutStudio app on your device"
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#1C222D] hover:bg-[#262E3C] border border-[#2F3748] text-[#E8ECF2] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Smartphone className="w-3.5 h-3.5 text-[#00D4C8]" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">App</span>
      </button>
    );
  }

  // Fallback guided modal on Android browsers without prompt yet or iOS Safari
  if (isAndroid || isIOS) {
    return (
      <>
        <button
          onClick={() => setShowGuide(true)}
          title="Add CutStudio to home screen"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#1C222D] hover:bg-[#262E3C] border border-[#2F3748] text-[#E8ECF2] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#00D4C8]" />
          <span>Install</span>
        </button>

        {showGuide && (
          <div
            onClick={() => setShowGuide(false)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[360px] rounded-xl bg-[#14171D] border border-[#282E3A] shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#222731]">
                <h3 className="text-sm font-semibold text-[#F1F3F6]">
                  {isAndroid ? 'Install on Android' : 'Install on iPhone / iPad'}
                </h3>
                <button
                  onClick={() => setShowGuide(false)}
                  className="p-1 rounded text-[#8C95A6] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-2.5 text-xs leading-relaxed text-[#C5CBD6]">
                {isAndroid ? (
                  <>
                    <p>1. Tap the browser menu (<strong>⋮</strong>) in the top right of Chrome.</p>
                    <p>2. Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
                    <p className="text-[#8C95A6] pt-1">
                      CutStudio runs fullscreen like a native Android app and caches assets for offline editing.
                    </p>
                  </>
                ) : (
                  <>
                    <p>1. Tap the <strong>Share</strong> button in the Safari toolbar.</p>
                    <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
                  </>
                )}
              </div>
              <div className="px-4 py-3 bg-[#101216] border-t border-[#222731] flex justify-end">
                <button
                  onClick={() => setShowGuide(false)}
                  className="px-4 py-1.5 rounded-md bg-[#00D4C8] text-[#061413] text-xs font-semibold cursor-pointer"
                >
                  Got it
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
