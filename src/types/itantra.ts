export type LanguageCode =
  | 'hi'
  | 'ta'
  | 'te'
  | 'bn'
  | 'mr'
  | 'gu'
  | 'kn'
  | 'ml'
  | 'pa'
  | 'or';

export interface IndianLanguage {
  id: number; // 0..9 (fits in 4 bits)
  code: LanguageCode;
  bcp47: string;
  name: string;
  nativeName: string;
  scriptName: string;
  region: string;
  sttModel: {
    name: string;
    sizeMb: number;
    ramMb: number;
    refWerPct: number;
    refRtf: number;
  };
  ttsModel: {
    name: string;
    sizeMb: number;
    ramMb: number;
    refMos: number;
    refRtf: number;
  };
}

export type PhraseKey =
  | 'sos_help'
  | 'medical'
  | 'water_food'
  | 'shelter'
  | 'flood'
  | 'fire'
  | 'trapped'
  | 'safe'
  | 'evacuate'
  | 'power_down'
  | 'child_missing'
  | 'road_blocked';

export interface EmergencyPhrase {
  id: number; // 1..255 for 1-byte token (0 reserved)
  key: PhraseKey;
  english: string;
  category: 'sos' | 'need' | 'status' | 'hazard';
  translations: Record<LanguageCode, string>;
}

export type PacketType = 'speech' | 'sos' | 'ack' | 'ping';
export type PacketPriority = 'normal' | 'high' | 'sos';
export type CompressionMode = 'raw' | 'dict' | 'deflate' | 'b64';

export interface DecodedPacketHeader {
  version: number;
  type: PacketType;
  priority: PacketPriority;
  compression: CompressionMode;
  langId: number;
  langCode: LanguageCode;
  seq: number;
  timestampDeltaSec: number;
  payloadLength: number;
  crcHex: string;
  crcValid: boolean;
}

export interface DecodedPacket {
  header: DecodedPacketHeader;
  text: string;
  englishGloss?: string;
  phraseId?: number;
  bytes: Uint8Array;
  hex: string;
  base64: string;
  rawUtf8Bytes: number;
  packetBytes: number;
  estimatedVoiceBytes: number;
  compressionVsVoice: number;
  compressionVsUtf8: number;
}

export type TransportKind = 'ble' | 'broadcast' | 'manual' | 'simulator';

export interface TransmissionMessage {
  id: string;
  direction: 'tx' | 'rx';
  senderLabel: string;
  langCode: LanguageCode;
  text: string;
  englishGloss?: string;
  priority: PacketPriority;
  type: PacketType;
  timestamp: number;
  durationSec: number;
  transport: TransportKind;
  packetHex: string;
  packetBase64: string;
  packetBytes: number;
  rawUtf8Bytes: number;
  estimatedVoiceBytes: number;
  compressionMode: CompressionMode;
  seq: number;
  crcHex: string;
  crcValid: boolean;
  acknowledged?: boolean;
}

export type RadioMode = 'ptt' | 'duplex';
export type AppTab = 'radio' | 'packets' | 'connect' | 'benchmarks';

export interface BLEConnectionState {
  supported: boolean;
  status: 'disconnected' | 'scanning' | 'connecting' | 'connected' | 'error';
  deviceName: string | null;
  deviceId: string | null;
  serviceUuid: string;
  txCharUuid: string;
  rxCharUuid: string;
  bytesSent: number;
  bytesReceived: number;
  packetsSent: number;
  packetsReceived: number;
  error: string | null;
}

export interface WerResult {
  werPct: number;
  substitutions: number;
  deletions: number;
  insertions: number;
  referenceWords: number;
  hypothesisWords: number;
}

export interface LiveBenchmarkRun {
  timestamp: number;
  iterations: number;
  avgEncodeMs: number;
  avgDecodeMs: number;
  avgDictPacketBytes: number;
  avgFreeformPacketBytes: number;
  codecRtf: number;
  vadIdleCpuPct: number;
  estimatedRamMb: number | null;
  cacheUsageKb: number | null;
  cacheQuotaMb: number | null;
}
