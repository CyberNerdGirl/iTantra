import React, { useMemo, useState } from 'react';
import { Copy, Check, Volume2, Trash2, ArrowDownToLine } from 'lucide-react';
import type { TransmissionMessage } from '../types/itantra';
import { LANGUAGE_BY_CODE } from '../lib/languages';
import { decodePacket, hexToBytes, parsePacketInput } from '../lib/codec';

interface PacketsViewProps {
  messages: TransmissionMessage[];
  onSpeakMessage: (msg: TransmissionMessage) => void;
  onImportPacket: (raw: string) => { ok: boolean; error?: string };
  onClearHistory: () => void;
}

type PacketFilter = 'all' | 'tx' | 'rx' | 'sos';

export const PacketsView: React.FC<PacketsViewProps> = ({
  messages,
  onSpeakMessage,
  onImportPacket,
  onClearHistory,
}) => {
  const [filter, setFilter] = useState<PacketFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(messages[0]?.id ?? null);
  const [copiedField, setCopiedField] = useState<'hex' | 'b64' | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [manualStatus, setManualStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    return messages.filter((m) => {
      if (filter === 'tx') return m.direction === 'tx';
      if (filter === 'rx') return m.direction === 'rx';
      if (filter === 'sos') return m.priority === 'sos';
      return true;
    });
  }, [messages, filter]);

  const activeMsg = useMemo(() => {
    return filtered.find((m) => m.id === selectedId) ?? filtered[0] ?? null;
  }, [filtered, selectedId]);

  const activeDecoded = useMemo(() => {
    if (!activeMsg) return null;
    const bytes = hexToBytes(activeMsg.packetHex);
    if (!bytes) return null;
    return decodePacket(bytes, activeMsg.durationSec);
  }, [activeMsg]);

  const copyText = async (value: string, field: 'hex' | 'b64') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // Clipboard API fallback ignored silently
    }
  };

  const handleDecodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    const preview = parsePacketInput(manualInput);
    if (!preview) {
      setManualStatus({ ok: false, text: 'Could not parse frame. Paste valid Hex or Base64 iTantra packet bytes.' });
      return;
    }
    const res = onImportPacket(manualInput);
    if (res.ok) {
      setManualStatus({
        ok: true,
        text: `Decoded ${preview.packetBytes} B (${LANGUAGE_BY_CODE[preview.header.langCode].name}) · CRC ${preview.header.crcValid ? 'pass' : 'fail'} and added to log.`,
      });
      setManualInput('');
    } else {
      setManualStatus({ ok: false, text: res.error ?? 'Failed to decode packet.' });
    }
  };

  const totalPacketBytes = messages.reduce((sum, m) => sum + m.packetBytes, 0);
  const totalVoiceBytes = messages.reduce((sum, m) => sum + m.estimatedVoiceBytes, 0);
  const savedPct =
    totalVoiceBytes > 0
      ? ((1 - totalPacketBytes / totalVoiceBytes) * 100).toFixed(2)
      : '0.00';

  return (
    <div className="space-y-6">
      {/* Compact Session Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-[#E2E6EC] p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Total Frames</p>
          <p className="mt-1 text-2xl font-display font-semibold text-[#0F172A] tabular-nums">
            {messages.length}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-[#E2E6EC] p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Transmitted Wire Bytes</p>
          <p className="mt-1 text-2xl font-display font-semibold text-[#0F172A] tabular-nums">
            {totalPacketBytes} B
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-[#E2E6EC] p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Raw Voice Equivalent</p>
          <p className="mt-1 text-2xl font-display font-semibold text-[#0F172A] tabular-nums">
            {(totalVoiceBytes / 1024).toFixed(1)} KB
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-[#E2E6EC] p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Bandwidth Saved</p>
          <p className="mt-1 text-2xl font-display font-semibold text-[#0F5C6E] tabular-nums">
            {savedPct}%
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Packet List */}
        <section className="lg:col-span-5 rounded-2xl bg-white border border-[#E2E6EC] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E2E6EC]">
            <div className="inline-flex items-center p-1 rounded-xl bg-[#F4F6F8] border border-[#E2E6EC]">
              {(['all', 'tx', 'rx', 'sos'] as PacketFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                    filter === f
                      ? 'bg-white text-[#0F172A] shadow-sm'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {f === 'all' ? 'All' : f === 'tx' ? 'Sent' : f === 'rx' ? 'Received' : 'SOS'}
                </button>
              ))}
            </div>

            {messages.length > 0 && (
              confirmClear ? (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      onClearHistory();
                      setConfirmClear(false);
                    }}
                    className="font-medium text-[#B91C1C] hover:underline"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-[#64748B] hover:text-[#0F172A]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  aria-label="Clear packet log"
                  className="min-h-[36px] px-2.5 inline-flex items-center gap-1 text-xs text-[#64748B] hover:text-[#B91C1C] transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              )
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#64748B]">
              No packets match this filter yet.
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E6EC] max-h-[520px] overflow-y-auto -mx-2 px-2">
              {filtered.map((msg) => {
                const isSelected = activeMsg?.id === msg.id;
                const lang = LANGUAGE_BY_CODE[msg.langCode];
                return (
                  <li key={msg.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(msg.id)}
                      className={`w-full text-left py-3.5 px-2.5 my-1 rounded-xl transition-colors ${
                        isSelected ? 'bg-[#0F5C6E]/8' : 'hover:bg-[#F4F6F8]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-[#64748B] tabular-nums">
                        <span className={msg.priority === 'sos' ? 'font-semibold text-[#B91C1C]' : 'font-medium text-[#0F172A]'}>
                          #{msg.seq} · {msg.direction === 'tx' ? 'TX' : 'RX'} · {lang.name}
                        </span>
                        <span>{msg.packetBytes} B</span>
                      </div>
                      <p className="mt-1 text-sm text-[#0F172A] truncate">{msg.text}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#64748B] truncate">
                        {msg.packetHex}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: Frame Inspector & Manual Decoder */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
            <h2 className="text-base font-semibold text-[#0F172A]">Binary Frame Inspector</h2>
            {!activeMsg || !activeDecoded ? (
              <p className="mt-3 text-sm text-[#64748B]">
                Select any transmitted or received packet to inspect its header bits, CRC-8 checksum,
                and compression ratio against raw voice.
              </p>
            ) : (
              <div className="mt-4 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-lg font-medium text-[#0F172A] leading-snug">
                      {activeMsg.text}
                    </p>
                    {activeMsg.englishGloss && (
                      <p className="text-xs text-[#475569] mt-0.5">{activeMsg.englishGloss}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onSpeakMessage(activeMsg)}
                    className="h-10 px-3.5 rounded-xl bg-[#0F5C6E] hover:bg-[#0B4654] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Volume2 className="h-4 w-4" />
                    Speak
                  </button>
                </div>

                {/* Header bit breakdown grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-xl bg-[#F4F6F8] p-3">
                    <span className="text-[#64748B] block">Version / Type</span>
                    <span className="mt-0.5 block font-mono font-medium text-[#0F172A]">
                      v{activeDecoded.header.version} · {activeDecoded.header.type}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#F4F6F8] p-3">
                    <span className="text-[#64748B] block">Priority / Seq</span>
                    <span className="mt-0.5 block font-mono font-medium text-[#0F172A]">
                      {activeDecoded.header.priority} · #{activeDecoded.header.seq}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#F4F6F8] p-3">
                    <span className="text-[#64748B] block">Compression</span>
                    <span className="mt-0.5 block font-mono font-medium text-[#0F172A]">
                      {activeDecoded.header.compression === 'dict'
                        ? 'Dict token'
                        : activeDecoded.header.compression === 'deflate'
                          ? 'Indic delta'
                          : 'UTF-8 raw'}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#F4F6F8] p-3">
                    <span className="text-[#64748B] block">CRC-8 Check</span>
                    <span className={`mt-0.5 block font-mono font-medium ${activeDecoded.header.crcValid ? 'text-[#0F766E]' : 'text-[#B91C1C]'}`}>
                      0x{activeDecoded.header.crcHex} · {activeDecoded.header.crcValid ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                </div>

                {/* Hex & Base64 Wire Output */}
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-xs text-[#64748B] mb-1">
                      <span>Hex Wire Frame ({activeDecoded.packetBytes} bytes)</span>
                      <button
                        type="button"
                        onClick={() => copyText(activeDecoded.hex, 'hex')}
                        className="inline-flex items-center gap-1 font-medium text-[#0F5C6E] hover:underline"
                      >
                        {copiedField === 'hex' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedField === 'hex' ? 'Copied' : 'Copy Hex'}
                      </button>
                    </div>
                    <div className="rounded-xl bg-[#0F172A] text-[#E2E8F0] p-3.5 font-mono text-xs break-all leading-relaxed tabular-nums">
                      {activeDecoded.hex}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs text-[#64748B] mb-1">
                      <span>Compact Share Code (Base64)</span>
                      <button
                        type="button"
                        onClick={() => copyText(activeDecoded.base64, 'b64')}
                        className="inline-flex items-center gap-1 font-medium text-[#0F5C6E] hover:underline"
                      >
                        {copiedField === 'b64' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedField === 'b64' ? 'Copied' : 'Copy Code'}
                      </button>
                    </div>
                    <div className="rounded-xl bg-[#F4F6F8] border border-[#E2E6EC] text-[#0F172A] px-3.5 py-2.5 font-mono text-xs break-all">
                      {activeDecoded.base64}
                    </div>
                  </div>
                </div>

                {/* Compression comparison bars */}
                <div className="pt-4 border-t border-[#E2E6EC] space-y-2.5 text-xs">
                  <div className="flex justify-between text-[#475569]">
                    <span>Raw 16 kHz PCM Voice</span>
                    <span className="font-mono tabular-nums">
                      {activeDecoded.estimatedVoiceBytes.toLocaleString()} B
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#E2E6EC] overflow-hidden">
                    <div className="h-full w-full bg-[#94A3B8]" />
                  </div>

                  <div className="flex justify-between text-[#475569] pt-1">
                    <span>Plain UTF-8 Text</span>
                    <span className="font-mono tabular-nums">{activeDecoded.rawUtf8Bytes} B</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#E2E6EC] overflow-hidden">
                    <div
                      className="h-full bg-[#475569]"
                      style={{
                        width: `${Math.max(2, Math.min(100, (activeDecoded.rawUtf8Bytes / Math.max(1, activeDecoded.estimatedVoiceBytes)) * 100))}%`,
                      }}
                    />
                  </div>

                  <div className="flex justify-between text-[#0F5C6E] font-medium pt-1">
                    <span>iTantra Binary Frame ({activeDecoded.compressionVsVoice}× smaller)</span>
                    <span className="font-mono tabular-nums">{activeDecoded.packetBytes} B</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#E2E6EC] overflow-hidden">
                    <div
                      className="h-full bg-[#0F5C6E]"
                      style={{
                        width: `${Math.max(1, Math.min(100, (activeDecoded.packetBytes / Math.max(1, activeDecoded.estimatedVoiceBytes)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Manual Offline Packet Decoder */}
          <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
            <h2 className="text-base font-semibold text-[#0F172A]">Decode Received Packet</h2>
            <p className="mt-1 text-xs text-[#64748B]">
              Paste a Hex frame or compact Base64 code received over Bluetooth Serial, SMS, or Nearby Share to verify CRC-8 and reconstruct speech locally.
            </p>
            <form onSubmit={handleDecodeSubmit} className="mt-4 flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Example: 54 02 1A 2B 01 03 8F"
                className="flex-1 min-w-0 h-11 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] px-3.5 font-mono text-xs text-[#0F172A]"
              />
              <button
                type="submit"
                disabled={!manualInput.trim()}
                className="h-11 px-4 rounded-xl bg-[#0F5C6E] hover:bg-[#0B4654] disabled:bg-[#CBD5E1] text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <ArrowDownToLine className="h-4 w-4" />
                Decode & Speak
              </button>
            </form>
            {manualStatus && (
              <p
                className={`mt-2.5 text-xs ${
                  manualStatus.ok ? 'text-[#0F766E]' : 'text-[#B91C1C]'
                }`}
              >
                {manualStatus.text}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
