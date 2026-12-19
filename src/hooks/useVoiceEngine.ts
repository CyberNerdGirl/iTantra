import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageCode } from '../types/itantra';
import { LANGUAGE_BY_CODE } from '../lib/languages';
import { hasSpeechRecognition } from '../lib/audio';

interface SpeechRecognitionResultItem {
  0: { transcript: string };
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultItem;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

export interface VoiceEngineOptions {
  langCode: LanguageCode;
  vadThresholdDb: number; // e.g., -42 dBFS
  silenceHangoverMs: number; // e.g., 750 ms for sentence boundary
  onSentenceComplete: (text: string, durationSec: number) => void;
  autoVadMode: boolean; // true for full-duplex continuous VAD
}

export function useVoiceEngine(opts: VoiceEngineOptions) {
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSpeakingDetected, setIsSpeakingDetected] = useState(false);
  const [dbLevel, setDbLevel] = useState(-60);
  const [waveform, setWaveform] = useState<number[]>(() => new Array<number>(20).fill(0.08));
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [idleCpuPct, setIdleCpuPct] = useState(1.8);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const transcriptBufferRef = useRef('');
  const speechStartRef = useRef<number | null>(null);
  const lastVoiceRef = useRef<number>(0);
  const capturingRef = useRef(false);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const finalizeUtterance = useCallback(() => {
    const text = transcriptBufferRef.current.trim();
    if (!text) return;
    const startMs = speechStartRef.current ?? Date.now() - 1800;
    const durationSec = Math.max(0.8, (Date.now() - startMs) / 1000);
    transcriptBufferRef.current = '';
    speechStartRef.current = null;
    setInterimTranscript('');
    setIsSpeakingDetected(false);
    optsRef.current.onSentenceComplete(text, durationSec);
  }, []);

  const stopCapture = useCallback(
    (flush = true) => {
      capturingRef.current = false;
      setIsCapturing(false);
      setIsSpeakingDetected(false);
      setDbLevel(-60);
      setWaveform(new Array<number>(20).fill(0.08));

      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
        recognitionRef.current = null;
      }

      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }

      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      analyserRef.current = null;

      if (flush) {
        finalizeUtterance();
      } else {
        transcriptBufferRef.current = '';
        setInterimTranscript('');
      }
    },
    [finalizeUtterance],
  );

  const startCapture = useCallback(async (): Promise<boolean> => {
    setError(null);
    transcriptBufferRef.current = '';
    speechStartRef.current = Date.now();
    lastVoiceRef.current = Date.now();
    capturingRef.current = true;
    setIsCapturing(true);

    // 1. Real microphone stream + AnalyserNode for Sentence-Boundary VAD & live waveform
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (!capturingRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }
        mediaStreamRef.current = stream;
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          const ctx = new Ctx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.72;
          src.connect(analyser);
          analyserRef.current = analyser;

          const timeData = new Float32Array(analyser.fftSize);
          const freqData = new Uint8Array(analyser.frequencyBinCount);
          let frameAccum = 0;
          let frameCount = 0;

          const tick = () => {
            if (!capturingRef.current || !analyserRef.current) return;
            const t0 = performance.now();
            analyserRef.current.getFloatTimeDomainData(timeData);
            analyserRef.current.getByteFrequencyData(freqData);

            let sumSq = 0;
            for (let i = 0; i < timeData.length; i++) {
              sumSq += timeData[i] * timeData[i];
            }
            const rms = Math.sqrt(sumSq / timeData.length);
            const db = rms > 0.00001 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
            setDbLevel(Math.round(db));

            // Sample 20 clean bars from voice frequencies (low-mid bins)
            const bars: number[] = [];
            for (let b = 0; b < 20; b++) {
              const startIdx = Math.floor(b * 2.2) + 1;
              const val = (freqData[startIdx] ?? 0) / 255;
              bars.push(Math.max(0.08, Math.min(1, val * 1.15)));
            }
            setWaveform(bars);

            const now = Date.now();
            const isAboveThreshold = db >= optsRef.current.vadThresholdDb;
            if (isAboveThreshold) {
              lastVoiceRef.current = now;
              if (!speechStartRef.current) speechStartRef.current = now;
              setIsSpeakingDetected(true);
            } else {
              const silenceMs = now - lastVoiceRef.current;
              if (silenceMs >= optsRef.current.silenceHangoverMs) {
                setIsSpeakingDetected(false);
                if (optsRef.current.autoVadMode && transcriptBufferRef.current.trim()) {
                  finalizeUtterance();
                }
              }
            }

            const dt = performance.now() - t0;
            frameAccum += dt;
            frameCount++;
            if (frameCount >= 30) {
              const avgMs = frameAccum / frameCount;
              // Duty cycle vs 16.67ms frame budget
              setIdleCpuPct(Number(Math.min(45, (avgMs / 16.67) * 100).toFixed(1)));
              frameAccum = 0;
              frameCount = 0;
            }

            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }
      }
    } catch {
      setError('Microphone permission denied. You can still send via Quick Phrases or the text composer.');
      capturingRef.current = false;
      setIsCapturing(false);
      return false;
    }

    // 2. Real SpeechRecognition STT for the active Indian language
    if (hasSpeechRecognition()) {
      const Ctor = (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).SpeechRecognition ||
        (
          window as unknown as {
            webkitSpeechRecognition?: new () => SpeechRecognitionLike;
          }
        ).webkitSpeechRecognition;

      if (Ctor) {
        const rec = new Ctor();
        rec.lang = LANGUAGE_BY_CODE[optsRef.current.langCode].bcp47;
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (event) => {
          let finalChunk = '';
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const item = event.results[i];
            if (item.isFinal) {
              finalChunk += `${item[0].transcript} `;
            } else {
              interim += item[0].transcript;
            }
          }
          if (finalChunk.trim()) {
            transcriptBufferRef.current = `${transcriptBufferRef.current} ${finalChunk}`.trim();
            lastVoiceRef.current = Date.now();
            if (optsRef.current.autoVadMode) {
              // In full-duplex mode, let hangover finalize or flush finalized sentences cleanly
              window.setTimeout(() => {
                if (
                  optsRef.current.autoVadMode &&
                  Date.now() - lastVoiceRef.current >= optsRef.current.silenceHangoverMs - 60 &&
                  transcriptBufferRef.current.trim()
                ) {
                  finalizeUtterance();
                }
              }, optsRef.current.silenceHangoverMs);
            }
          }
          setInterimTranscript(`${transcriptBufferRef.current} ${interim}`.trim());
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed') {
            setError('Microphone access was blocked by the browser.');
          } else if (ev.error === 'no-speech' || ev.error === 'aborted') {
            // Normal silence boundary
          } else if (ev.error === 'network') {
            setError('Browser STT needs local language pack or internet. Use Quick Phrases for 100% offline transmission.');
          }
        };

        rec.onend = () => {
          if (capturingRef.current && optsRef.current.autoVadMode) {
            try {
              rec.start();
            } catch {
              // Ignore restart race
            }
          }
        };

        try {
          rec.start();
          recognitionRef.current = rec;
        } catch {
          // Ignore already started error
        }
      }
    } else {
      setError('Speech recognition is unavailable in this browser. Live VAD meter is active — use Quick Phrases or text to transmit.');
    }

    return true;
  }, [finalizeUtterance]);

  useEffect(() => {
    return () => {
      stopCapture(false);
    };
  }, [stopCapture]);

  return {
    isCapturing,
    isSpeakingDetected,
    dbLevel,
    waveform,
    interimTranscript,
    error,
    idleCpuPct,
    startCapture,
    stopCapture,
    clearError: () => setError(null),
    sttSupported: hasSpeechRecognition(),
  };
}
