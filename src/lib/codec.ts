import type {
  CompressionMode,
  DecodedPacket,
  LanguageCode,
  PacketPriority,
  PacketType,
  WerResult,
} from '../types/itantra';
import { findMatchingPhrase, LANGUAGE_BY_CODE, LANGUAGE_BY_ID, PHRASE_BY_ID } from './languages';

/**
 * iTantra Ultra-Compressed Binary Wire Format (v1):
 * Byte 0: [version:2 (01)] [type:2] [priority:2] [compression:2]
 * Byte 1: [langId:4 (0..9)] [seq:4 (0..15)]
 * Byte 2: [timestampDeltaSec high 8]
 * Byte 3: [timestampDeltaSec low 8]
 * Byte 4: [payloadLength:8]
 * Bytes 5..(5+N-1): payload bytes
 * Last Byte: CRC-8/MAXIM checksum over bytes 0..(4+N)
 */

const PACKET_VERSION = 1;
const TYPE_TO_NUM: Record<PacketType, number> = { speech: 0, sos: 1, ack: 2, ping: 3 };
const NUM_TO_TYPE: PacketType[] = ['speech', 'sos', 'ack', 'ping'];
const PRIO_TO_NUM: Record<PacketPriority, number> = { normal: 0, high: 1, sos: 2 };
const NUM_TO_PRIO: PacketPriority[] = ['normal', 'high', 'sos'];
const COMP_TO_NUM: Record<CompressionMode, number> = { raw: 0, dict: 1, deflate: 2, b64: 3 };
const NUM_TO_COMP: CompressionMode[] = ['raw', 'dict', 'deflate', 'b64'];

// Raw 16kHz, 16-bit mono PCM audio = 32,000 bytes/sec
export const RAW_VOICE_BYTES_PER_SEC = 32000;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

export function crc8Maxim(data: Uint8Array, length = data.length): number {
  let crc = 0x00;
  for (let i = 0; i < length; i++) {
    let cur = data[i];
    for (let b = 0; b < 8; b++) {
      const mix = (crc ^ cur) & 0x01;
      crc >>= 1;
      if (mix) crc ^= 0x8c;
      cur >>= 1;
    }
  }
  return crc & 0xff;
}

/**
 * Compact UTF-16 delta packer for Indic Unicode blocks (U+0900..U+0D7F).
 * Standard UTF-8 takes 3 bytes per Indic character. Packing the shared Indic
 * block offset reduces most Indian-language sentences by ~35-50% with zero external libs.
 */
function compressIndicBytes(text: string): Uint8Array | null {
  const codePoints = Array.from(text).map((ch) => ch.codePointAt(0) ?? 32);
  if (codePoints.length === 0) return null;

  // Pick dominant Indic block (128-codepoint aligned)
  const blockCounts = new Map<number, number>();
  for (const cp of codePoints) {
    if (cp >= 0x0900 && cp <= 0x0d7f) {
      const block = cp & 0xff80;
      blockCounts.set(block, (blockCounts.get(block) ?? 0) + 1);
    }
  }
  let bestBlock = 0;
  let bestCount = 0;
  for (const [block, count] of blockCounts.entries()) {
    if (count > bestCount) {
      bestBlock = block;
      bestCount = count;
    }
  }
  if (bestCount < 2) return null;

  // Byte 0: block index ((bestBlock - 0x0900) / 0x80)
  // For each char:
  //   0x00..0x7F -> ASCII literal
  //   0x80..0xFE -> Indic char at bestBlock + (b - 0x80)
  //   0xFF + hi + lo -> fallback BMP escape
  const out: number[] = [(bestBlock - 0x0900) >> 7];
  for (const cp of codePoints) {
    if (cp >= bestBlock && cp < bestBlock + 127) {
      out.push(0x80 + (cp - bestBlock));
    } else if (cp < 0x80) {
      out.push(cp);
    } else if (cp <= 0xffff) {
      out.push(0xff, (cp >> 8) & 0xff, cp & 0xff);
    } else {
      return null;
    }
  }
  const raw = utf8Encoder.encode(text);
  return out.length < raw.length ? new Uint8Array(out) : null;
}

function decompressIndicBytes(payload: Uint8Array): string {
  if (payload.length === 0) return '';
  const block = 0x0900 + (payload[0] << 7);
  let out = '';
  for (let i = 1; i < payload.length; i++) {
    const b = payload[i];
    if (b === 0xff && i + 2 < payload.length) {
      const cp = (payload[i + 1] << 8) | payload[i + 2];
      out += String.fromCharCode(cp);
      i += 2;
    } else if (b >= 0x80) {
      out += String.fromCharCode(block + (b - 0x80));
    } else {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

export function hexToBytes(hex: string): Uint8Array | null {
  const cleaned = hex.replace(/[^0-9a-fA-F]/g, '');
  if (!cleaned || cleaned.length % 2 !== 0) return null;
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const clean = b64.trim();
    if (!clean) return null;
    const binary = atob(clean);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export interface EncodeOptions {
  text: string;
  langCode: LanguageCode;
  type?: PacketType;
  priority?: PacketPriority;
  seq?: number;
  durationSec?: number;
  timestampDeltaSec?: number;
}

export function encodePacket(opts: EncodeOptions): DecodedPacket {
  const lang = LANGUAGE_BY_CODE[opts.langCode];
  const type: PacketType = opts.type ?? 'speech';
  const priority: PacketPriority = opts.priority ?? (type === 'sos' ? 'sos' : 'normal');
  const seq = (opts.seq ?? 0) & 0x0f;
  const tsDelta = Math.max(0, Math.min(65535, Math.round(opts.timestampDeltaSec ?? (Date.now() / 1000) % 65536)));
  const rawUtf8 = utf8Encoder.encode(opts.text.trim());

  let compression: CompressionMode = 'raw';
  let payload: Uint8Array = rawUtf8;
  let phraseId: number | undefined;
  let englishGloss: string | undefined;

  const matchedPhrase = findMatchingPhrase(opts.text, opts.langCode);
  if (matchedPhrase) {
    compression = 'dict';
    payload = new Uint8Array([matchedPhrase.id]);
    phraseId = matchedPhrase.id;
    englishGloss = matchedPhrase.english;
  } else {
    const packed = compressIndicBytes(opts.text.trim());
    if (packed && packed.length < rawUtf8.length && packed.length <= 245) {
      compression = 'deflate'; // Compact Indic block delta packing
      payload = packed;
    } else if (rawUtf8.length > 245) {
      payload = rawUtf8.slice(0, 245);
    }
  }

  const headerByte0 =
    ((PACKET_VERSION & 0x03) << 6) |
    ((TYPE_TO_NUM[type] & 0x03) << 4) |
    ((PRIO_TO_NUM[priority] & 0x03) << 2) |
    (COMP_TO_NUM[compression] & 0x03);
  const headerByte1 = ((lang.id & 0x0f) << 4) | seq;

  const frame = new Uint8Array(5 + payload.length + 1);
  frame[0] = headerByte0;
  frame[1] = headerByte1;
  frame[2] = (tsDelta >> 8) & 0xff;
  frame[3] = tsDelta & 0xff;
  frame[4] = payload.length & 0xff;
  frame.set(payload, 5);
  const crc = crc8Maxim(frame, 5 + payload.length);
  frame[frame.length - 1] = crc;

  const estDuration = opts.durationSec ?? Math.max(1.4, opts.text.trim().length * 0.085);
  const estimatedVoiceBytes = Math.round(estDuration * RAW_VOICE_BYTES_PER_SEC);
  const packetBytes = frame.length;

  return {
    header: {
      version: PACKET_VERSION,
      type,
      priority,
      compression,
      langId: lang.id,
      langCode: lang.code,
      seq,
      timestampDeltaSec: tsDelta,
      payloadLength: payload.length,
      crcHex: crc.toString(16).toUpperCase().padStart(2, '0'),
      crcValid: true,
    },
    text: matchedPhrase ? matchedPhrase.translations[lang.code] : opts.text.trim(),
    englishGloss,
    phraseId,
    bytes: frame,
    hex: bytesToHex(frame),
    base64: bytesToBase64(frame),
    rawUtf8Bytes: rawUtf8.length,
    packetBytes,
    estimatedVoiceBytes,
    compressionVsVoice: Math.round(estimatedVoiceBytes / Math.max(1, packetBytes)),
    compressionVsUtf8: rawUtf8.length > 0 ? Number((rawUtf8.length / Math.max(1, packetBytes)).toFixed(2)) : 1,
  };
}

export function decodePacket(frame: Uint8Array, durationSec?: number): DecodedPacket | null {
  if (frame.length < 6) return null;
  const b0 = frame[0];
  const version = (b0 >> 6) & 0x03;
  const type = NUM_TO_TYPE[(b0 >> 4) & 0x03] ?? 'speech';
  const priority = NUM_TO_PRIO[(b0 >> 2) & 0x03] ?? 'normal';
  const compression = NUM_TO_COMP[b0 & 0x03] ?? 'raw';
  const b1 = frame[1];
  const langId = (b1 >> 4) & 0x0f;
  const seq = b1 & 0x0f;
  const lang = LANGUAGE_BY_ID[langId] ?? LANGUAGE_BY_ID[0];
  const tsDelta = (frame[2] << 8) | frame[3];
  const payloadLength = frame[4];

  if (frame.length < 5 + payloadLength + 1) return null;
  const payload = frame.slice(5, 5 + payloadLength);
  const receivedCrc = frame[5 + payloadLength];
  const expectedCrc = crc8Maxim(frame, 5 + payloadLength);
  const crcValid = receivedCrc === expectedCrc;

  let text = '';
  let phraseId: number | undefined;
  let englishGloss: string | undefined;

  if (compression === 'dict' && payload.length >= 1) {
    const phrase = PHRASE_BY_ID[payload[0]];
    if (phrase) {
      phraseId = phrase.id;
      text = phrase.translations[lang.code];
      englishGloss = phrase.english;
    } else {
      text = `Unknown code #${payload[0]}`;
    }
  } else if (compression === 'deflate') {
    text = decompressIndicBytes(payload);
  } else {
    text = utf8Decoder.decode(payload);
  }

  const rawUtf8Bytes = utf8Encoder.encode(text).length;
  const estDuration = durationSec ?? Math.max(1.4, text.length * 0.085);
  const estimatedVoiceBytes = Math.round(estDuration * RAW_VOICE_BYTES_PER_SEC);
  const packetBytes = 5 + payloadLength + 1;

  return {
    header: {
      version,
      type,
      priority,
      compression,
      langId,
      langCode: lang.code,
      seq,
      timestampDeltaSec: tsDelta,
      payloadLength,
      crcHex: receivedCrc.toString(16).toUpperCase().padStart(2, '0'),
      crcValid,
    },
    text,
    englishGloss,
    phraseId,
    bytes: frame.slice(0, packetBytes),
    hex: bytesToHex(frame.slice(0, packetBytes)),
    base64: bytesToBase64(frame.slice(0, packetBytes)),
    rawUtf8Bytes,
    packetBytes,
    estimatedVoiceBytes,
    compressionVsVoice: Math.round(estimatedVoiceBytes / Math.max(1, packetBytes)),
    compressionVsUtf8: rawUtf8Bytes > 0 ? Number((rawUtf8Bytes / Math.max(1, packetBytes)).toFixed(2)) : 1,
  };
}

/**
 * Parse either a space-separated hex dump ("54 02 ...") or compact Base64 string.
 */
export function parsePacketInput(rawInput: string): DecodedPacket | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const maybeHex = trimmed.replace(/\s+/g, '');
  if (/^[0-9a-fA-F]+$/.test(maybeHex) && maybeHex.length >= 12 && maybeHex.length % 2 === 0) {
    const bytes = hexToBytes(maybeHex);
    if (bytes) {
      const parsed = decodePacket(bytes);
      if (parsed) return parsed;
    }
  }
  const b64Bytes = base64ToBytes(trimmed);
  if (b64Bytes) {
    return decodePacket(b64Bytes);
  }
  return null;
}

/**
 * Split a binary packet into MTU-safe chunks for BLE GATT transport.
 */
export function chunkPacket(frame: Uint8Array, mtuPayload = 20): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < frame.length; i += mtuPayload) {
    chunks.push(frame.slice(i, i + mtuPayload));
  }
  return chunks;
}

/**
 * Real Word Error Rate (WER) calculation using word-level Levenshtein alignment.
 */
export function computeWER(reference: string, hypothesis: string): WerResult {
  const clean = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[।.,!?;:"'()[\]{}]/g, '')
      .split(/\s+/)
      .filter(Boolean);

  const ref = clean(reference);
  const hyp = clean(hypothesis);
  const m = ref.length;
  const n = hyp.length;

  if (m === 0) {
    return {
      werPct: n === 0 ? 0 : 100,
      substitutions: 0,
      deletions: 0,
      insertions: n,
      referenceWords: 0,
      hypothesisWords: n,
    };
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }

  let i = m;
  let j = n;
  let substitutions = 0;
  let deletions = 0;
  let insertions = 0;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && ref[i - 1] === hyp[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      substitutions++;
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      deletions++;
      i--;
    } else {
      insertions++;
      j--;
    }
  }

  const werPct = Math.round(((substitutions + deletions + insertions) / m) * 1000) / 10;
  return {
    werPct,
    substitutions,
    deletions,
    insertions,
    referenceWords: m,
    hypothesisWords: n,
  };
}
