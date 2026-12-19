import type { LanguageCode } from '../types/itantra';
import { LANGUAGE_BY_CODE } from './languages';

let audioCtx: AudioContext | null = null;
let activeSirenStop: (() => void) | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Subtle classic walkie-talkie key-up / roger beep.
 */
export function playRogerBeep(kind: 'start' | 'end' = 'end'): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  if (kind === 'start') {
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.055);
  } else {
    osc.frequency.setValueAtTime(960, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.075);
  }
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.09, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.095);
}

/**
 * Soft incoming message chime.
 */
export function playReceiveChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(523.25, now);
  osc.frequency.setValueAtTime(659.25, now + 0.07);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.08, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.22);
}

/**
 * Non-interruptible max-volume dual-tone emergency attention signal (853 Hz + 960 Hz).
 */
export function startDistressSiren(): () => void {
  stopDistressSiren();
  const ctx = getAudioContext();
  if (!ctx) return () => {};

  let stopped = false;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.28, ctx.currentTime);
  master.connect(ctx.destination);

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  osc1.type = 'square';
  osc2.type = 'sine';
  osc1.frequency.setValueAtTime(853, ctx.currentTime);
  osc2.frequency.setValueAtTime(960, ctx.currentTime);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1900, ctx.currentTime);

  osc1.connect(filter);
  osc2.connect(filter);
  filter.connect(master);

  osc1.start();
  osc2.start();

  // Pulse cadence: 400ms on, 250ms off
  let high = true;
  const pulseId = window.setInterval(() => {
    if (stopped || !ctx) return;
    high = !high;
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(high ? 0.28 : 0.01, t);
  }, 360);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(pulseId);
    try {
      osc1.stop();
      osc2.stop();
      master.disconnect();
    } catch {
      // Oscillator already stopped
    }
    if (activeSirenStop === stop) {
      activeSirenStop = null;
    }
  };
  activeSirenStop = stop;
  return stop;
}

export function stopDistressSiren(): void {
  if (activeSirenStop) {
    activeSirenStop();
  }
}

export interface VoiceInfo {
  voice: SpeechSynthesisVoice | null;
  exactMatch: boolean;
  localService: boolean;
  name: string;
}

export function getBestVoiceForLanguage(langCode: LanguageCode): VoiceInfo {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { voice: null, exactMatch: false, localService: false, name: 'Unavailable' };
  }
  const voices = window.speechSynthesis.getVoices();
  const target = LANGUAGE_BY_CODE[langCode];
  const prefix = langCode.toLowerCase();

  // Priority 1: Local exact BCP-47 match (true offline!)
  const localExact = voices.find(
    (v) => v.localService && v.lang.toLowerCase() === target.bcp47.toLowerCase(),
  );
  if (localExact) {
    return { voice: localExact, exactMatch: true, localService: true, name: localExact.name };
  }

  // Priority 2: Any exact BCP-47 match
  const anyExact = voices.find((v) => v.lang.toLowerCase() === target.bcp47.toLowerCase());
  if (anyExact) {
    return { voice: anyExact, exactMatch: true, localService: anyExact.localService, name: anyExact.name };
  }

  // Priority 3: Local prefix match (e.g., hi, ta)
  const localPrefix = voices.find((v) => v.localService && v.lang.toLowerCase().startsWith(prefix));
  if (localPrefix) {
    return { voice: localPrefix, exactMatch: true, localService: true, name: localPrefix.name };
  }

  // Priority 4: Any prefix match
  const anyPrefix = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (anyPrefix) {
    return { voice: anyPrefix, exactMatch: true, localService: anyPrefix.localService, name: anyPrefix.name };
  }

  // Priority 5: Indian English fallback
  const enIn = voices.find((v) => v.lang.toLowerCase() === 'en-in');
  if (enIn) {
    return { voice: enIn, exactMatch: false, localService: enIn.localService, name: enIn.name };
  }

  return {
    voice: voices[0] ?? null,
    exactMatch: false,
    localService: voices[0]?.localService ?? false,
    name: voices[0]?.name ?? 'Default system voice',
  };
}

export interface SpeakOptions {
  text: string;
  langCode: LanguageCode;
  fallbackText?: string;
  rate?: number;
  volume?: number;
  priority?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
}

export function speakText(opts: SpeakOptions): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts.onEnd?.();
    return false;
  }

  try {
    if (opts.priority) {
      window.speechSynthesis.cancel();
    } else if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
    }

    const best = getBestVoiceForLanguage(opts.langCode);
    const speakContent = best.exactMatch || !opts.fallbackText ? opts.text : opts.fallbackText;
    const utterance = new SpeechSynthesisUtterance(speakContent);

    if (best.voice) {
      utterance.voice = best.voice;
    }
    utterance.lang = best.exactMatch ? LANGUAGE_BY_CODE[opts.langCode].bcp47 : 'en-IN';
    utterance.rate = opts.rate ?? (opts.priority ? 0.92 : 1.0);
    utterance.volume = opts.priority ? 1.0 : Math.min(1, Math.max(0.1, opts.volume ?? 0.95));
    utterance.pitch = opts.priority ? 1.05 : 1.0;

    utterance.onstart = () => opts.onStart?.();
    utterance.onend = () => opts.onEnd?.();
    utterance.onerror = () => opts.onEnd?.();

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    opts.onEnd?.();
    return false;
  }
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function hasSpeechRecognition(): boolean {
  if (typeof window === 'undefined') return false;
  return 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
}

export function hasSpeechSynthesis(): boolean {
  if (typeof window === 'undefined') return false;
  return 'speechSynthesis' in window;
}
