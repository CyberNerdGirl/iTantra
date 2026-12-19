import React from 'react';
import { Download, Smartphone, X, Share } from 'lucide-react';

interface PWAInstallModalProps {
  open: boolean;
  onClose: () => void;
  isIOS: boolean;
  isInstallable: boolean;
  onTriggerInstall: () => Promise<boolean>;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({
  open,
  onClose,
  isIOS,
  isInstallable,
  onTriggerInstall,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F172A]/45 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E2E6EC] p-6 pb-8 sm:pb-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-[#E2E6EC] mx-auto mb-4 sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F5C6E]/10 text-[#0F5C6E]">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 id="install-modal-title" className="text-lg font-semibold text-[#0F172A]">
                Install iTantra on Mobile
              </h2>
              <p className="text-xs text-[#64748B]">Works offline once added to your home screen</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install guide"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F4F6F8] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-sm text-[#475569] leading-relaxed">
          {isInstallable ? (
            <>
              <p>
                Install iTantra directly as a standalone mobile app. It caches the entire interface,
                codec, and phrase dictionary locally for zero-internet emergency use.
              </p>
              <button
                type="button"
                onClick={async () => {
                  await onTriggerInstall();
                  onClose();
                }}
                className="w-full h-12 rounded-xl bg-[#0F5C6E] hover:bg-[#0B4654] text-white font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="h-4 w-4" />
                Install App Now
              </button>
            </>
          ) : isIOS ? (
            <ol className="space-y-3 list-decimal list-inside">
              <li>
                Open this page in <span className="font-medium text-[#0F172A]">Safari</span> on your iPhone or iPad.
              </li>
              <li>
                Tap the <Share className="inline h-4 w-4 mx-0.5 text-[#0F5C6E]" />{' '}
                <span className="font-medium text-[#0F172A]">Share</span> button in the browser bar.
              </li>
              <li>
                Scroll down and select{' '}
                <span className="font-medium text-[#0F172A]">Add to Home Screen</span>, then tap{' '}
                <span className="font-medium text-[#0F172A]">Add</span>.
              </li>
            </ol>
          ) : (
            <ol className="space-y-3 list-decimal list-inside">
              <li>
                Open this link in <span className="font-medium text-[#0F172A]">Chrome</span> or{' '}
                <span className="font-medium text-[#0F172A]">Edge</span> on your Android phone (required for Web Bluetooth).
              </li>
              <li>
                Tap the browser menu (<span className="font-medium text-[#0F172A]">⋮</span>) in the top right corner.
              </li>
              <li>
                Tap <span className="font-medium text-[#0F172A]">Install app</span> or{' '}
                <span className="font-medium text-[#0F172A]">Add to Home screen</span>.
              </li>
            </ol>
          )}

          <div className="pt-4 border-t border-[#E2E6EC] text-xs text-[#64748B]">
            For a native Android APK with Bluetooth Classic RFCOMM and bundled INT8 TFLite/Vosk
            models, wrap this build output with Capacitor or a Trusted Web Activity (see Connect tab).
          </div>
        </div>

        {!isInstallable && (
          <button
            type="button"
            onClick={onClose}
            className="mt-5 w-full h-11 rounded-xl border border-[#E2E6EC] text-sm font-medium text-[#0F172A] hover:bg-[#F4F6F8] transition-colors"
          >
            Got it
          </button>
        )}
      </div>
    </div>
  );
};
