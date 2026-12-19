import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  AlertTriangle,
  Volume2,
  Send,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Droplets,
  HeartPulse,
  ShieldCheck,
  Flame,
  Home,
  LifeBuoy,
} from 'lucide-react';
import type {
  BLEConnectionState,
  LanguageCode,
  RadioMode,
  TransmissionMessage,
} from '../types/itantra';
import { EMERGENCY_PHRASES, INDIAN_LANGUAGES, LANGUAGE_BY_CODE } from '../lib/languages';
import { getBestVoiceForLanguage } from '../lib/audio';

interface RadioViewProps {
  langCode: LanguageCode;
  onChangeLang: (code: LanguageCode) => void;
  radioMode: RadioMode;
  onChangeMode: (mode: RadioMode) => void;
  messages: TransmissionMessage[];
  onSendText: (text: string, isSos?: boolean, durationSec?: number) => void;
  onSpeakMessage: (msg: TransmissionMessage) => void;
  onStopSpeaking: () => void;
  isCapturing: boolean;
  isSpeakingDetected: boolean;
  dbLevel: number;
  waveform: number[];
  interimTranscript: string;
  voiceError: string | null;
  onClearVoiceError: () => void;
  vadThresholdDb: number;
  onChangeVadThreshold: (v: number) => void;
  silenceHangoverMs: number;
  onChangeSilenceHangover: (v: number) => void;
  onStartCapture: () => void;
  onStopCapture: (flush?: boolean) => void;
  bleState: BLEConnectionState;
  autoSpeakIncoming: boolean;
  onToggleAutoSpeak: () => void;
  speakingMsgId: string | null;
}

const PHRASE_ICONS: Record<string, React.ReactNode> = {
  sos_help: <AlertTriangle className="h-4 w-4 text-[#B91C1C]" />,
  medical: <HeartPulse className="h-4 w-4 text-[#0F5C6E]" />,
  water_food: <Droplets className="h-4 w-4 text-[#0F5C6E]" />,
  shelter: <Home className="h-4 w-4 text-[#0F5C6E]" />,
  flood: <Droplets className="h-4 w-4 text-[#B91C1C]" />,
  fire: <Flame className="h-4 w-4 text-[#B91C1C]" />,
  trapped: <LifeBuoy className="h-4 w-4 text-[#B91C1C]" />,
  safe: <ShieldCheck className="h-4 w-4 text-[#0F766E]" />,
};

export const RadioView: React.FC<RadioViewProps> = ({
  langCode,
  onChangeLang,
  radioMode,
  onChangeMode,
  messages,
  onSendText,
  onSpeakMessage,
  isCapturing,
  isSpeakingDetected,
  dbLevel,
  waveform,
  interimTranscript,
  voiceError,
  onClearVoiceError,
  vadThresholdDb,
  onChangeVadThreshold,
  silenceHangoverMs,
  onChangeSilenceHangover,
  onStartCapture,
  onStopCapture,
  bleState,
  autoSpeakIncoming,
  onToggleAutoSpeak,
  speakingMsgId,
}) => {
  const [composerText, setComposerText] = useState('');
  const [showVadSettings, setShowVadSettings] = useState(false);
  const [showAllPhrases, setShowAllPhrases] = useState(false);
  const [sosHoldPct, setSosHoldPct] = useState(0);
  const [voiceReadyLabel, setVoiceReadyLabel] = useState('');
  const sosTimerRef = useRef<number | null>(null);
  const sosStartRef = useRef<number>(0);
  const pttHoldingRef = useRef(false);

  const activeLang = LANGUAGE_BY_CODE[langCode];

  useEffect(() => {
    const refreshVoices = () => {
      const info = getBestVoiceForLanguage(langCode);
      if (!info.voice) {
        setVoiceReadyLabel('Text ready (no system voice installed)');
      } else if (info.exactMatch && info.localService) {
        setVoiceReadyLabel(`Offline voice ready · ${info.name}`);
      } else if (info.exactMatch) {
        setVoiceReadyLabel(`Voice matched · ${info.name}`);
      } else {
        setVoiceReadyLabel(`Fallback voice · ${info.name}`);
      }
    };
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
      return () => window.speechSynthesis.removeEventListener('voiceschanged', refreshVoices);
    }
  }, [langCode]);

  // Keyboard Spacebar PTT shortcut when not typing in an input
  useEffect(() => {
    if (radioMode !== 'ptt') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      if (!pttHoldingRef.current) {
        pttHoldingRef.current = true;
        onStartCapture();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (pttHoldingRef.current) {
        pttHoldingRef.current = false;
        onStopCapture(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [radioMode, onStartCapture, onStopCapture]);

  const startSosHold = () => {
    sosStartRef.current = Date.now();
    if (sosTimerRef.current !== null) window.clearInterval(sosTimerRef.current);
    sosTimerRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - sosStartRef.current) / 1100) * 100);
      setSosHoldPct(pct);
      if (pct >= 100) {
        if (sosTimerRef.current !== null) window.clearInterval(sosTimerRef.current);
        sosTimerRef.current = null;
        setSosHoldPct(0);
        const sosPhrase = EMERGENCY_PHRASES[0];
        onSendText(sosPhrase.translations[langCode], true, 2.2);
      }
    }, 30);
  };

  const cancelSosHold = () => {
    if (sosTimerRef.current !== null) {
      window.clearInterval(sosTimerRef.current);
      sosTimerRef.current = null;
    }
    setSosHoldPct(0);
  };

  const handleComposerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composerText.trim()) return;
    onSendText(composerText.trim(), false);
    setComposerText('');
  };

  const visiblePhrases = showAllPhrases ? EMERGENCY_PHRASES : EMERGENCY_PHRASES.slice(0, 6);
  const meterPct = Math.max(0, Math.min(100, ((dbLevel + 60) / 60) * 100));
  const thresholdPct = Math.max(0, Math.min(100, ((vadThresholdDb + 60) / 60) * 100));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Primary Radio Controls */}
      <div className="lg:col-span-6 space-y-5">
        <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
          {/* Language & Mode Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 min-w-0">
              <label htmlFor="lang-select" className="block text-xs font-medium text-[#64748B] mb-1">
                Active Language (10 Indian languages)
              </label>
              <select
                id="lang-select"
                value={langCode}
                onChange={(e) => onChangeLang(e.target.value as LanguageCode)}
                className="w-full h-11 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] px-3 text-sm font-medium text-[#0F172A] cursor-pointer"
              >
                {INDIAN_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} · {l.name} ({l.bcp47})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:pt-5 shrink-0">
              <div
                className="inline-flex items-center p-1 rounded-xl bg-[#F4F6F8] border border-[#E2E6EC] w-full sm:w-auto"
                role="tablist"
                aria-label="Radio mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={radioMode === 'ptt'}
                  onClick={() => {
                    if (isCapturing) onStopCapture(false);
                    onChangeMode('ptt');
                  }}
                  className={`flex-1 sm:flex-none px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                    radioMode === 'ptt'
                      ? 'bg-white text-[#0F172A] shadow-sm'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  Push-to-Talk
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={radioMode === 'duplex'}
                  onClick={() => {
                    if (isCapturing) onStopCapture(false);
                    onChangeMode('duplex');
                  }}
                  className={`flex-1 sm:flex-none px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                    radioMode === 'duplex'
                      ? 'bg-white text-[#0F172A] shadow-sm'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  Full-Duplex
                </button>
              </div>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
            <span className="truncate">{voiceReadyLabel}</span>
            <button
              type="button"
              onClick={onToggleAutoSpeak}
              className="text-xs font-medium text-[#0F5C6E] hover:underline whitespace-nowrap shrink-0"
            >
              Auto-speak: {autoSpeakIncoming ? 'On' : 'Off'}
            </button>
          </div>

          {/* Live Waveform & Sentence-Boundary VAD Meter */}
          <div className="mt-5 pt-5 border-t border-[#E2E6EC]">
            <div className="flex items-center justify-between text-xs text-[#64748B] mb-2">
              <span className="flex items-center gap-1.5 font-medium text-[#475569]">
                {isCapturing && isSpeakingDetected && (
                  <span className="h-2 w-2 rounded-full bg-[#0F5C6E]" aria-hidden="true" />
                )}
                {isCapturing
                  ? isSpeakingDetected
                    ? 'Speech detected'
                    : 'Listening for voice'
                  : 'Sentence-boundary VAD ready'}
              </span>
              <span className="font-mono tabular-nums">
                {dbLevel} dBFS · {silenceHangoverMs} ms pause
              </span>
            </div>

            <div className="h-16 flex items-end justify-between gap-1 px-2 py-2 rounded-xl bg-[#F4F6F8]">
              {waveform.map((amp, i) => (
                <span
                  key={i}
                  className={`flex-1 rounded-sm transition-transform duration-75 origin-bottom ${
                    isCapturing && isSpeakingDetected
                      ? 'bg-[#0F5C6E]'
                      : isCapturing
                        ? 'bg-[#0F5C6E]/45'
                        : 'bg-[#CBD5E1]'
                  }`}
                  style={{
                    height: '100%',
                    transform: `scaleY(${Math.max(0.1, amp)})`,
                  }}
                  aria-hidden="true"
                />
              ))}
            </div>

            {/* dBFS threshold bar */}
            <div className="relative mt-2 h-1.5 w-full rounded-full bg-[#E2E6EC] overflow-hidden">
              <div
                className="h-full bg-[#0F5C6E] transition-[width] duration-75"
                style={{ width: `${meterPct}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[#0F172A]"
                style={{ left: `${thresholdPct}%` }}
                aria-hidden="true"
              />
            </div>

            <div className="mt-2 flex items-center justify-between">
              <span className="text-[11px] text-[#64748B]">
                Link: {bleState.status === 'connected' ? `Bluetooth (${bleState.deviceName})` : 'Local tab link'}
              </span>
              <button
                type="button"
                onClick={() => setShowVadSettings((s) => !s)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#475569] hover:text-[#0F172A] min-h-[32px] whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                VAD tuning
              </button>
            </div>

            {showVadSettings && (
              <div className="mt-3 pt-3 border-t border-[#E2E6EC] grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <label className="space-y-1.5 block">
                  <div className="flex justify-between text-[#475569]">
                    <span>Voice threshold</span>
                    <span className="font-mono tabular-nums">{vadThresholdDb} dBFS</span>
                  </div>
                  <input
                    type="range"
                    min={-55}
                    max={-20}
                    step={1}
                    value={vadThresholdDb}
                    onChange={(e) => onChangeVadThreshold(Number(e.target.value))}
                    className="w-full accent-[#0F5C6E]"
                  />
                </label>
                <label className="space-y-1.5 block">
                  <div className="flex justify-between text-[#475569]">
                    <span>Sentence pause</span>
                    <span className="font-mono tabular-nums">{silenceHangoverMs} ms</span>
                  </div>
                  <input
                    type="range"
                    min={400}
                    max={1600}
                    step={50}
                    value={silenceHangoverMs}
                    onChange={(e) => onChangeSilenceHangover(Number(e.target.value))}
                    className="w-full accent-[#0F5C6E]"
                  />
                </label>
              </div>
            )}

            {interimTranscript && (
              <div className="mt-3 rounded-xl bg-[#0F5C6E]/8 px-3.5 py-2.5 text-sm text-[#0F172A]">
                {interimTranscript}
              </div>
            )}

            {voiceError && (
              <div className="mt-3 flex items-start justify-between gap-2 rounded-xl bg-[#FEF3C7] px-3.5 py-2.5 text-xs text-[#92400E]">
                <span>{voiceError}</span>
                <button
                  type="button"
                  onClick={onClearVoiceError}
                  className="font-medium underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>

          {/* Dominant Focal Anchor: PTT or Full-Duplex Control + SOS Hold */}
          <div className="mt-6 flex flex-col sm:flex-row items-stretch gap-3">
            {radioMode === 'ptt' ? (
              <button
                type="button"
                onMouseDown={() => {
                  pttHoldingRef.current = true;
                  onStartCapture();
                }}
                onMouseUp={() => {
                  if (pttHoldingRef.current) {
                    pttHoldingRef.current = false;
                    onStopCapture(true);
                  }
                }}
                onMouseLeave={() => {
                  if (pttHoldingRef.current) {
                    pttHoldingRef.current = false;
                    onStopCapture(true);
                  }
                }}
                onTouchStart={(e) => {
                  e.preventDefault();
                  pttHoldingRef.current = true;
                  onStartCapture();
                }}
                onTouchEnd={() => {
                  if (pttHoldingRef.current) {
                    pttHoldingRef.current = false;
                    onStopCapture(true);
                  }
                }}
                onTouchCancel={() => {
                  if (pttHoldingRef.current) {
                    pttHoldingRef.current = false;
                    onStopCapture(true);
                  }
                }}
                className={`flex-1 min-h-[76px] rounded-2xl px-6 font-display font-semibold text-base flex items-center justify-center gap-3 select-none transition-colors active:scale-[0.985] ${
                  isCapturing
                    ? 'bg-[#0B4654] text-white'
                    : 'bg-[#0F5C6E] hover:bg-[#0B4654] text-white'
                }`}
              >
                {isCapturing ? <MicOff className="h-6 w-6 shrink-0" /> : <Mic className="h-6 w-6 shrink-0" />}
                <span className="whitespace-nowrap">
                  {isCapturing ? 'Release to Send Packet' : 'Hold to Talk'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => (isCapturing ? onStopCapture(true) : onStartCapture())}
                className={`flex-1 min-h-[76px] rounded-2xl px-6 font-display font-semibold text-base flex items-center justify-center gap-3 transition-colors active:scale-[0.985] ${
                  isCapturing
                    ? 'bg-[#0F172A] hover:bg-[#1E293B] text-white'
                    : 'bg-[#0F5C6E] hover:bg-[#0B4654] text-white'
                }`}
              >
                {isCapturing ? (
                  <PhoneOff className="h-6 w-6 shrink-0" />
                ) : (
                  <PhoneCall className="h-6 w-6 shrink-0" />
                )}
                <span className="whitespace-nowrap">
                  {isCapturing ? 'End Full-Duplex Call' : 'Start Full-Duplex Call'}
                </span>
              </button>
            )}

            <button
              type="button"
              onMouseDown={startSosHold}
              onMouseUp={cancelSosHold}
              onMouseLeave={cancelSosHold}
              onTouchStart={(e) => {
                e.preventDefault();
                startSosHold();
              }}
              onTouchEnd={cancelSosHold}
              onTouchCancel={cancelSosHold}
              className="relative overflow-hidden sm:w-36 min-h-[56px] sm:min-h-[76px] rounded-2xl bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] text-[#B91C1C] font-semibold text-sm flex items-center justify-center gap-2 select-none active:scale-[0.985] transition-colors shrink-0"
              aria-label="Hold to send priority SOS distress alert"
            >
              <span
                className="absolute inset-y-0 left-0 bg-[#FCA5A5]/60 transition-[width] duration-75"
                style={{ width: `${sosHoldPct}%` }}
                aria-hidden="true"
              />
              <span className="relative flex items-center gap-2 whitespace-nowrap">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {sosHoldPct > 0 ? 'Sending...' : 'Hold SOS'}
              </span>
            </button>
          </div>

          <p className="mt-2.5 text-center text-xs text-[#64748B]">
            {radioMode === 'ptt'
              ? 'Hold button or press Spacebar to speak. Release compresses speech into a low-bitrate packet.'
              : 'Continuous listening sends a compressed packet automatically after each sentence pause.'}
          </p>

          {/* Direct Text-to-Packet Composer */}
          <form onSubmit={handleComposerSubmit} className="mt-5 pt-5 border-t border-[#E2E6EC] flex items-center gap-2">
            <input
              type="text"
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              placeholder={`Type a message in ${activeLang.name} or English...`}
              className="flex-1 min-w-0 h-11 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] px-3.5 text-sm text-[#0F172A] placeholder:text-[#64748B]"
            />
            <button
              type="submit"
              disabled={!composerText.trim()}
              aria-label="Send compressed packet"
              className="h-11 px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0B4654] disabled:bg-[#CBD5E1] disabled:cursor-not-allowed text-white text-sm font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </section>

        {/* Non-Literate One-Tap Emergency Phrase Board */}
        <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Quick Emergency Phrases</h2>
              <p className="text-xs text-[#64748B]">
                One-tap 7-byte dictionary packets in {activeLang.nativeName} · No internet needed
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAllPhrases((s) => !s)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5C6E] hover:underline whitespace-nowrap shrink-0 min-h-[36px]"
            >
              {showAllPhrases ? 'Show less' : 'All 12'}
              {showAllPhrases ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {visiblePhrases.map((phrase) => {
              const isSos = phrase.key === 'sos_help';
              return (
                <button
                  key={phrase.id}
                  type="button"
                  onClick={() => onSendText(phrase.translations[langCode], isSos, 2.4)}
                  className={`text-left rounded-xl border p-3.5 min-h-[60px] flex items-start gap-2.5 transition-colors active:scale-[0.99] ${
                    isSos
                      ? 'border-[#FECACA] bg-[#FEF2F2]/70 hover:bg-[#FEE2E2]/80'
                      : 'border-[#E2E6EC] bg-[#F4F6F8]/60 hover:bg-[#F4F6F8]'
                  }`}
                >
                  <span className="mt-0.5 shrink-0">
                    {PHRASE_ICONS[phrase.key] ?? <AlertTriangle className="h-4 w-4 text-[#0F5C6E]" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-[#0F172A] leading-snug">
                      {phrase.translations[langCode]}
                    </span>
                    <span className="block text-xs text-[#64748B] mt-0.5 truncate">
                      {phrase.english}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Right Column: Live Transmission Feed */}
      <section className="lg:col-span-6 rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-2 pb-4 border-b border-[#E2E6EC]">
          <h2 className="text-base font-semibold text-[#0F172A]">Transmissions</h2>
          <span className="text-xs text-[#64748B] tabular-nums">
            {messages.length} {messages.length === 1 ? 'packet' : 'packets'}
          </span>
        </div>

        {messages.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-sm font-medium text-[#0F172A]">No transmissions yet</p>
            <p className="mt-1 text-xs text-[#64748B] max-w-xs mx-auto">
              Hold Talk, tap a Quick Phrase, or send a message from the Connect tab to see ultra-compressed packet streaming and speech playback.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#E2E6EC] max-h-[680px] overflow-y-auto -mx-2 px-2">
            {messages.map((msg) => {
              const lang = LANGUAGE_BY_CODE[msg.langCode];
              const ratio = Math.round(msg.estimatedVoiceBytes / Math.max(1, msg.packetBytes));
              const timeStr = new Date(msg.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
              const isPlaying = speakingMsgId === msg.id;

              return (
                <li key={msg.id} className="py-4 first:pt-4 last:pb-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#64748B] tabular-nums">
                        <span className={`font-medium ${msg.priority === 'sos' ? 'text-[#B91C1C]' : 'text-[#0F172A]'}`}>
                          {msg.priority === 'sos'
                            ? 'SOS Distress'
                            : msg.direction === 'tx'
                              ? 'Sent'
                              : msg.senderLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{lang.name}</span>
                        <span aria-hidden="true">·</span>
                        <span>{msg.packetBytes} B</span>
                        <span aria-hidden="true">·</span>
                        <span>{ratio}× smaller</span>
                        <span aria-hidden="true">·</span>
                        <span>{timeStr}</span>
                      </div>

                      <p className="mt-1.5 text-[15px] font-medium text-[#0F172A] leading-relaxed">
                        {msg.text}
                      </p>
                      {msg.englishGloss && (
                        <p className="mt-0.5 text-xs text-[#475569]">{msg.englishGloss}</p>
                      )}
                      <div className="mt-1.5 font-mono text-[11px] text-[#64748B] tabular-nums truncate">
                        {msg.packetHex} · CRC {msg.crcValid ? 'pass' : 'fail'}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSpeakMessage(msg)}
                      aria-label={`Play speech for ${msg.text}`}
                      className={`min-h-[44px] min-w-[44px] shrink-0 rounded-xl border flex items-center justify-center transition-colors ${
                        isPlaying
                          ? 'bg-[#0F5C6E] border-[#0F5C6E] text-white'
                          : 'bg-[#F4F6F8] border-[#E2E6EC] text-[#0F172A] hover:bg-[#E2E6EC]'
                      }`}
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
