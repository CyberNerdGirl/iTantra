import { useCallback, useEffect, useRef, useState } from 'react';
import { Radio, Binary, Bluetooth, BarChart3, Download, WifiOff } from 'lucide-react';
import type {
  AppTab,
  BLEConnectionState,
  LanguageCode,
  RadioMode,
  TransmissionMessage,
  TransportKind,
} from './types/itantra';
import { decodePacket, encodePacket, parsePacketInput } from './lib/codec';
import { EMERGENCY_PHRASES, INDIAN_LANGUAGES } from './lib/languages';
import {
  playReceiveChime,
  playRogerBeep,
  speakText,
  startDistressSiren,
  stopDistressSiren,
  stopSpeaking,
} from './lib/audio';
import {
  BLEPacketTransport,
  isWebBluetoothSupported,
  LocalBroadcastTransport,
  NORDIC_UART_RX_CHAR_UUID,
  NORDIC_UART_SERVICE_UUID,
  NORDIC_UART_TX_CHAR_UUID,
} from './lib/transport';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { useVoiceEngine } from './hooks/useVoiceEngine';
import { RadioView } from './components/RadioView';
import { PacketsView } from './components/PacketsView';
import { ConnectView } from './components/ConnectView';
import { BenchmarksView } from './components/BenchmarksView';
import { DistressOverlay } from './components/DistressOverlay';
import { PWAInstallModal } from './components/PWAInstallModal';

const STORAGE_KEYS = {
  messages: 'itantra_messages_v1',
  lang: 'itantra_lang_v1',
  channel: 'itantra_channel_v1',
  label: 'itantra_callsign_v1',
  mos: 'itantra_mos_v1',
  vadDb: 'itantra_vad_db_v1',
  vadMs: 'itantra_vad_ms_v1',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const DEFAULT_MOS: Record<LanguageCode, number> = INDIAN_LANGUAGES.reduce(
  (acc, lang) => {
    acc[lang.code] = lang.ttsModel.refMos;
    return acc;
  },
  {} as Record<LanguageCode, number>,
);

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof Radio }> = [
  { id: 'radio', label: 'Radio', icon: Radio },
  { id: 'packets', label: 'Packets', icon: Binary },
  { id: 'connect', label: 'Connect', icon: Bluetooth },
  { id: 'benchmarks', label: 'Benchmarks', icon: BarChart3 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('radio');
  const [langCode, setLangCode] = useState<LanguageCode>(() => loadJson(STORAGE_KEYS.lang, 'hi'));
  const [radioMode, setRadioMode] = useState<RadioMode>('ptt');
  const [channelName, setChannelName] = useState<string>(() =>
    loadJson(STORAGE_KEYS.channel, 'itantra-mesh-ch1'),
  );
  const [nodeLabel, setNodeLabel] = useState<string>(() =>
    loadJson(STORAGE_KEYS.label, 'Field Unit 1'),
  );
  const [messages, setMessages] = useState<TransmissionMessage[]>(() =>
    loadJson(STORAGE_KEYS.messages, []),
  );
  const [mosRatings, setMosRatings] = useState<Record<LanguageCode, number>>(() =>
    loadJson(STORAGE_KEYS.mos, DEFAULT_MOS),
  );
  const [vadThresholdDb, setVadThresholdDb] = useState<number>(() =>
    loadJson(STORAGE_KEYS.vadDb, -42),
  );
  const [silenceHangoverMs, setSilenceHangoverMs] = useState<number>(() =>
    loadJson(STORAGE_KEYS.vadMs, 750),
  );
  const [autoSpeakIncoming, setAutoSpeakIncoming] = useState(true);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [activeDistress, setActiveDistress] = useState<TransmissionMessage | null>(null);
  const [installModalOpen, setInstallModalOpen] = useState(false);

  const [bleState, setBleState] = useState<BLEConnectionState>({
    supported: isWebBluetoothSupported(),
    status: 'disconnected',
    deviceName: null,
    deviceId: null,
    serviceUuid: NORDIC_UART_SERVICE_UUID,
    txCharUuid: NORDIC_UART_TX_CHAR_UUID,
    rxCharUuid: NORDIC_UART_RX_CHAR_UUID,
    bytesSent: 0,
    bytesReceived: 0,
    packetsSent: 0,
    packetsReceived: 0,
    error: null,
  });

  const seqRef = useRef(0);
  const bleRef = useRef<BLEPacketTransport | null>(null);
  const bcRef = useRef<LocalBroadcastTransport | null>(null);
  const activeDistressRef = useRef<TransmissionMessage | null>(null);
  activeDistressRef.current = activeDistress;
  const autoSpeakRef = useRef(autoSpeakIncoming);
  autoSpeakRef.current = autoSpeakIncoming;

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  // Persist user preferences and local history for offline reload
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.messages, JSON.stringify(messages.slice(0, 100)));
    } catch {
      // Storage full fallback
    }
  }, [messages]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.lang, JSON.stringify(langCode)), [langCode]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.channel, JSON.stringify(channelName)), [channelName]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.label, JSON.stringify(nodeLabel)), [nodeLabel]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.mos, JSON.stringify(mosRatings)), [mosRatings]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.vadDb, JSON.stringify(vadThresholdDb)), [vadThresholdDb]);
  useEffect(() => localStorage.setItem(STORAGE_KEYS.vadMs, JSON.stringify(silenceHangoverMs)), [silenceHangoverMs]);

  const handleSpeakMessage = useCallback((msg: TransmissionMessage, priority = false) => {
    setSpeakingMsgId(msg.id);
    speakText({
      text: msg.text,
      fallbackText: msg.englishGloss,
      langCode: msg.langCode,
      priority,
      onEnd: () => setSpeakingMsgId((cur) => (cur === msg.id ? null : cur)),
    });
  }, []);

  const triggerDistressPlayback = useCallback(
    (msg: TransmissionMessage) => {
      setActiveDistress(msg);
      startDistressSiren();
      // Play non-interruptible max-volume TTS shortly after attention tone starts
      window.setTimeout(() => {
        if (activeDistressRef.current?.id === msg.id) {
          stopDistressSiren();
          handleSpeakMessage(msg, true);
        }
      }, 1500);
    },
    [handleSpeakMessage],
  );

  const handleIncomingFrame = useCallback(
    (frame: Uint8Array, senderLabel: string, transport: TransportKind, durationSec = 2.0) => {
      const decoded = decodePacket(frame, durationSec);
      if (!decoded) return;

      const msg: TransmissionMessage = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        direction: 'rx',
        senderLabel,
        langCode: decoded.header.langCode,
        text: decoded.text,
        englishGloss: decoded.englishGloss,
        priority: decoded.header.priority,
        type: decoded.header.type,
        timestamp: Date.now(),
        durationSec,
        transport,
        packetHex: decoded.hex,
        packetBase64: decoded.base64,
        packetBytes: decoded.packetBytes,
        rawUtf8Bytes: decoded.rawUtf8Bytes,
        estimatedVoiceBytes: decoded.estimatedVoiceBytes,
        compressionMode: decoded.header.compression,
        seq: decoded.header.seq,
        crcHex: decoded.header.crcHex,
        crcValid: decoded.header.crcValid,
      };

      setMessages((prev) => [msg, ...prev]);

      if (msg.priority === 'sos' || msg.type === 'sos') {
        triggerDistressPlayback(msg);
      } else {
        playReceiveChime();
        if (autoSpeakRef.current && !activeDistressRef.current) {
          handleSpeakMessage(msg, false);
        }
      }
    },
    [handleSpeakMessage, triggerDistressPlayback],
  );

  // Initialize Bluetooth & BroadcastChannel transports once
  useEffect(() => {
    const ble = new BLEPacketTransport();
    ble.setHandlers(
      (frame) => handleIncomingFrame(frame, ble.state.deviceName || 'BLE Peer', 'ble'),
      (state) => setBleState(state),
    );
    bleRef.current = ble;

    const bc = new LocalBroadcastTransport();
    bcRef.current = bc;
    bc.start(channelName, (frame, senderLabel, durationSec) => {
      handleIncomingFrame(frame, senderLabel, 'broadcast', durationSec);
    });

    return () => {
      ble.disconnect();
      bc.stop();
      stopDistressSiren();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rebind BroadcastChannel when user changes channel ID
  useEffect(() => {
    if (!bcRef.current) return;
    bcRef.current.start(channelName, (frame, senderLabel, durationSec) => {
      handleIncomingFrame(frame, senderLabel, 'broadcast', durationSec);
    });
  }, [channelName, handleIncomingFrame]);

  const sendText = useCallback(
    async (text: string, isSos = false, durationSec?: number) => {
      if (activeDistressRef.current && !isSos) return;
      const clean = text.trim();
      if (!clean) return;

      const seq = seqRef.current % 16;
      seqRef.current += 1;
      const estDuration = durationSec ?? Math.max(1.4, clean.length * 0.085);
      const packet = encodePacket({
        text: clean,
        langCode,
        type: isSos ? 'sos' : 'speech',
        priority: isSos ? 'sos' : 'normal',
        seq,
        durationSec: estDuration,
      });

      let usedTransport: TransportKind = 'broadcast';
      if (bleRef.current && bleRef.current.state.status === 'connected') {
        const sentBle = await bleRef.current.sendPacket(packet.bytes);
        if (sentBle) usedTransport = 'ble';
      }
      bcRef.current?.send(packet.bytes, nodeLabel.trim() || 'Field Unit', estDuration);

      const msg: TransmissionMessage = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        direction: 'tx',
        senderLabel: nodeLabel.trim() || 'Field Unit',
        langCode,
        text: packet.text,
        englishGloss: packet.englishGloss,
        priority: packet.header.priority,
        type: packet.header.type,
        timestamp: Date.now(),
        durationSec: estDuration,
        transport: usedTransport,
        packetHex: packet.hex,
        packetBase64: packet.base64,
        packetBytes: packet.packetBytes,
        rawUtf8Bytes: packet.rawUtf8Bytes,
        estimatedVoiceBytes: packet.estimatedVoiceBytes,
        compressionMode: packet.header.compression,
        seq: packet.header.seq,
        crcHex: packet.header.crcHex,
        crcValid: packet.header.crcValid,
      };

      setMessages((prev) => [msg, ...prev]);
      playRogerBeep('end');
    },
    [langCode, nodeLabel],
  );

  const voice = useVoiceEngine({
    langCode,
    vadThresholdDb,
    silenceHangoverMs,
    autoVadMode: radioMode === 'duplex',
    onSentenceComplete: (text, durationSec) => {
      sendText(text, false, durationSec);
    },
  });

  const handleStartCapture = useCallback(() => {
    if (activeDistressRef.current) return;
    playRogerBeep('start');
    voice.startCapture();
  }, [voice]);

  const handleStopCapture = useCallback(
    (flush = true) => {
      voice.stopCapture(flush);
    },
    [voice],
  );

  const handleAcknowledgeDistress = useCallback((msg: TransmissionMessage) => {
    stopDistressSiren();
    stopSpeaking();
    setSpeakingMsgId(null);
    setActiveDistress(null);
    setMessages((prev) =>
      prev.map((item) => (item.id === msg.id ? { ...item, acknowledged: true } : item)),
    );
  }, []);

  const handleSimulateIncoming = useCallback(
    (isSos: boolean) => {
      const phrase = isSos
        ? EMERGENCY_PHRASES[0]
        : EMERGENCY_PHRASES[Math.floor(Math.random() * (EMERGENCY_PHRASES.length - 1)) + 1];
      const pkt = encodePacket({
        text: phrase.translations[langCode],
        langCode,
        type: isSos ? 'sos' : 'speech',
        priority: isSos ? 'sos' : 'normal',
        seq: (seqRef.current++) % 16,
        durationSec: isSos ? 2.5 : 2.1,
      });
      handleIncomingFrame(
        pkt.bytes,
        isSos ? 'Rescue Node B (SOS)' : 'Relief Station B',
        'simulator',
        isSos ? 2.5 : 2.1,
      );
      if (!isSos) setActiveTab('radio');
    },
    [langCode, handleIncomingFrame],
  );

  const handleImportPacket = useCallback(
    (raw: string): { ok: boolean; error?: string } => {
      const parsed = parsePacketInput(raw);
      if (!parsed) {
        return { ok: false, error: 'Invalid packet bytes. Check the Hex or Base64 string.' };
      }
      handleIncomingFrame(parsed.bytes, 'Imported Frame', 'manual', 2.0);
      return { ok: true };
    },
    [handleIncomingFrame],
  );

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) setInstallModalOpen(true);
    } else {
      setInstallModalOpen(true);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F8] text-[#0F172A] flex flex-col">
      {/* Desktop & Mobile Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#E2E6EC] pt-safe">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('radio')}
            className="flex items-center gap-2 font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#0F5C6E]" fill="none" aria-hidden="true">
              <line x1="4" y1="10" x2="4" y2="14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <line x1="8" y1="7" x2="8" y2="17" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <line x1="12" y1="4" x2="12" y2="20" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <line x1="16" y1="7" x2="16" y2="17" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <line x1="20" y1="10" x2="20" y2="14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
            iTantra
          </button>

          {/* Zone 2: Desktop 4 single-line text nav links */}
          <nav className="hidden md:flex items-center gap-7 h-full" aria-label="Primary navigation">
            {NAV_ITEMS.map(({ id, label }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`h-full px-1 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#0F5C6E] text-[#0F172A]'
                      : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action (Install App on mobile/desktop) */}
          <div className="flex items-center shrink-0">
            {!isInstalled && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="h-9 px-3.5 rounded-lg bg-[#0F5C6E] hover:bg-[#0B4654] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Install App
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:py-7">
        {activeTab === 'radio' && (
          <RadioView
            langCode={langCode}
            onChangeLang={setLangCode}
            radioMode={radioMode}
            onChangeMode={setRadioMode}
            messages={messages}
            onSendText={sendText}
            onSpeakMessage={(m) => handleSpeakMessage(m, false)}
            onStopSpeaking={stopSpeaking}
            isCapturing={voice.isCapturing}
            isSpeakingDetected={voice.isSpeakingDetected}
            dbLevel={voice.dbLevel}
            waveform={voice.waveform}
            interimTranscript={voice.interimTranscript}
            voiceError={voice.error}
            onClearVoiceError={voice.clearError}
            vadThresholdDb={vadThresholdDb}
            onChangeVadThreshold={setVadThresholdDb}
            silenceHangoverMs={silenceHangoverMs}
            onChangeSilenceHangover={setSilenceHangoverMs}
            onStartCapture={handleStartCapture}
            onStopCapture={handleStopCapture}
            bleState={bleState}
            autoSpeakIncoming={autoSpeakIncoming}
            onToggleAutoSpeak={() => setAutoSpeakIncoming((v) => !v)}
            speakingMsgId={speakingMsgId}
          />
        )}

        {activeTab === 'packets' && (
          <PacketsView
            messages={messages}
            onSpeakMessage={(m) => handleSpeakMessage(m, false)}
            onImportPacket={handleImportPacket}
            onClearHistory={() => setMessages([])}
          />
        )}

        {activeTab === 'connect' && (
          <ConnectView
            bleState={bleState}
            onConnectBle={(profile, custom) => bleRef.current?.connect(profile, custom) ?? Promise.resolve(false)}
            onDisconnectBle={() => bleRef.current?.disconnect()}
            channelName={channelName}
            onChangeChannelName={setChannelName}
            nodeLabel={nodeLabel}
            onChangeNodeLabel={setNodeLabel}
            localSenderId={bcRef.current?.senderId ?? 'LOCAL'}
            langCode={langCode}
            onSimulateIncoming={handleSimulateIncoming}
            isOnline={isOnline}
            isInstalled={isInstalled}
            onOpenInstall={handleInstallClick}
          />
        )}

        {activeTab === 'benchmarks' && (
          <BenchmarksView
            idleCpuPct={voice.idleCpuPct}
            langCode={langCode}
            mosRatings={mosRatings}
            onRateMos={(code, rating) => setMosRatings((prev) => ({ ...prev, [code]: rating }))}
          />
        )}
      </main>

      {/* Subtle Offline Notice (only shown when actually offline) */}
      {!isOnline && (
        <div className="fixed bottom-20 md:bottom-5 left-4 z-30 flex items-center gap-2 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          <WifiOff className="h-3.5 w-3.5" />
          Offline Mode — Local cache active
        </div>
      )}

      {/* Mobile Fixed Bottom Tab Bar (Thumb Zone) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E2E6EC] pb-safe"
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-[#0F5C6E]' : 'text-[#64748B]'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.25 : 1.75} />
                <span className="text-[11px] font-medium leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Non-Interruptible Max-Volume Priority Distress Overlay */}
      <DistressOverlay
        alert={activeDistress}
        onReplaySpeech={(msg) => handleSpeakMessage(msg, true)}
        onAcknowledge={handleAcknowledgeDistress}
        isSpeaking={Boolean(activeDistress && speakingMsgId === activeDistress.id)}
      />

      {/* Mobile / PWA Installation Modal */}
      <PWAInstallModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        isIOS={isIOS}
        isInstallable={isInstallable}
        onTriggerInstall={install}
      />
    </div>
  );
}
