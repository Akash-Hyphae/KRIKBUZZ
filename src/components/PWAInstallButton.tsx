import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWA.ts';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="min-h-[36px] px-3 flex items-center gap-1.5 text-xs font-medium border border-[#173F32] text-[#173F32] hover:bg-[#173F32] hover:text-[#F7F4EC] transition-colors whitespace-nowrap cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        Install Offline App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[36px] px-3 flex items-center gap-1.5 text-xs font-medium border border-[#DDD6C7] text-[#16241B] hover:bg-[#EFECE2] whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Add to Home Screen
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F291E]/55 p-4">
            <div className="w-full max-w-sm bg-[#FFFFFF] border border-[#DDD6C7] p-6 space-y-4">
              <h3 className="text-lg font-semibold text-[#16241B]">Install KRIKBUZZ LIVE on iOS</h3>
              <p className="text-xs text-[#526056] leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and select <strong>Add to Home Screen</strong> to keep the offline scorecard ready.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-10 bg-[#173F32] text-[#F7F4EC] text-xs font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
