import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Volume2, CheckCircle2 } from 'lucide-react';
import type { TransmissionMessage } from '../types/itantra';
import { LANGUAGE_BY_CODE } from '../lib/languages';

interface DistressOverlayProps {
  alert: TransmissionMessage | null;
  onReplaySpeech: (msg: TransmissionMessage) => void;
  onAcknowledge: (msg: TransmissionMessage) => void;
  isSpeaking: boolean;
}

export const DistressOverlay: React.FC<DistressOverlayProps> = ({
  alert,
  onReplaySpeech,
  onAcknowledge,
  isSpeaking,
}) => {
  const [holdProgress, setHoldProgress] = useState(0);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);

  useEffect(() => {
    setHoldProgress(0);
    return () => {
      if (holdTimerRef.current !== null) {
        window.clearInterval(holdTimerRef.current);
      }
    };
  }, [alert?.id]);

  if (!alert) return null;

  const lang = LANGUAGE_BY_CODE[alert.langCode];

  const startHold = () => {
    holdStartRef.current = Date.now();
    if (holdTimerRef.current !== null) window.clearInterval(holdTimerRef.current);
    holdTimerRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - holdStartRef.current) / 900) * 100);
      setHoldProgress(pct);
      if (pct >= 100) {
        if (holdTimerRef.current !== null) window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
        onAcknowledge(alert);
      }
    }, 30);
  };

  const cancelHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldProgress(0);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#7F1D1D] p-4 sm:p-6 text-white"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="distress-title"
    >
      <div className="w-full max-w-lg rounded-3xl bg-[#991B1B] border border-white/25 p-6 sm:p-8 shadow-2xl">
        <div className="flex items-center gap-3 text-white">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <div>
            <p className="text-xs font-medium text-white/80 tracking-wide">
              Priority distress broadcast · Max-volume override
            </p>
            <h2 id="distress-title" className="text-2xl font-bold leading-tight">
              Emergency Alert Received
            </h2>
          </div>
        </div>

        <div className="mt-6 rounded-2xl bg-black/20 p-5 space-y-2">
          <p className="text-2xl sm:text-3xl font-semibold leading-snug text-white">
            {alert.text}
          </p>
          {alert.englishGloss && (
            <p className="text-base text-white/85 pt-1">{alert.englishGloss}</p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/80 tabular-nums">
          <span>{lang.name} ({lang.nativeName})</span>
          <span aria-hidden="true">·</span>
          <span>From {alert.senderLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{alert.packetBytes} bytes</span>
          <span aria-hidden="true">·</span>
          <span>CRC {alert.crcValid ? 'pass' : 'failed'}</span>
          {isSpeaking && (
            <>
              <span aria-hidden="true">·</span>
              <span>Playing speech</span>
            </>
          )}
        </div>

        <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onReplaySpeech(alert)}
            className="h-13 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <Volume2 className="h-5 w-5" />
            Replay Alert Speech
          </button>

          <button
            type="button"
            onMouseDown={startHold}
            onMouseUp={cancelHold}
            onMouseLeave={cancelHold}
            onTouchStart={(e) => {
              e.preventDefault();
              startHold();
            }}
            onTouchEnd={cancelHold}
            onTouchCancel={cancelHold}
            className="relative overflow-hidden h-13 rounded-xl bg-white text-[#7F1D1D] font-semibold text-sm flex items-center justify-center gap-2 select-none active:scale-[0.98] transition-transform"
          >
            <span
              className="absolute inset-y-0 left-0 bg-[#FECACA] transition-[width] duration-75"
              style={{ width: `${holdProgress}%` }}
              aria-hidden="true"
            />
            <span className="relative flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5" />
              {holdProgress > 0 ? 'Hold to Confirm...' : 'Hold to Acknowledge'}
            </span>
          </button>
        </div>

        <p className="mt-4 text-center text-xs text-white/75">
          Normal walkie-talkie input is locked until this distress alert is acknowledged.
        </p>
      </div>
    </div>
  );
};
