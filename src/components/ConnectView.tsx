import React, { useState } from 'react';
import {
  Bluetooth,
  BluetoothConnected,
  Radio,
  AlertTriangle,
  Smartphone,
  Download,
  MessageSquare,
} from 'lucide-react';
import type { BLEConnectionState, LanguageCode } from '../types/itantra';
import {
  HM10_SERVICE_UUID,
  NORDIC_UART_RX_CHAR_UUID,
  NORDIC_UART_SERVICE_UUID,
  NORDIC_UART_TX_CHAR_UUID,
} from '../lib/transport';
import { LANGUAGE_BY_CODE } from '../lib/languages';

interface ConnectViewProps {
  bleState: BLEConnectionState;
  onConnectBle: (
    profile: 'nordic' | 'hm10' | 'custom',
    custom?: { service: string; tx: string; rx: string },
  ) => Promise<boolean>;
  onDisconnectBle: () => void;
  channelName: string;
  onChangeChannelName: (name: string) => void;
  nodeLabel: string;
  onChangeNodeLabel: (label: string) => void;
  localSenderId: string;
  langCode: LanguageCode;
  onSimulateIncoming: (isSos: boolean) => void;
  isOnline: boolean;
  isInstalled: boolean;
  onOpenInstall: () => void;
}

export const ConnectView: React.FC<ConnectViewProps> = ({
  bleState,
  onConnectBle,
  onDisconnectBle,
  channelName,
  onChangeChannelName,
  nodeLabel,
  onChangeNodeLabel,
  localSenderId,
  langCode,
  onSimulateIncoming,
  isOnline,
  isInstalled,
  onOpenInstall,
}) => {
  const [profile, setProfile] = useState<'nordic' | 'hm10' | 'custom'>('nordic');
  const [customService, setCustomService] = useState(NORDIC_UART_SERVICE_UUID);
  const [customTx, setCustomTx] = useState(NORDIC_UART_TX_CHAR_UUID);
  const [customRx, setCustomRx] = useState(NORDIC_UART_RX_CHAR_UUID);
  const activeLang = LANGUAGE_BY_CODE[langCode];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Bluetooth LE & Local Peer Link */}
      <div className="lg:col-span-7 space-y-6">
        <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${
                  bleState.status === 'connected'
                    ? 'bg-[#0F766E]/12 text-[#0F766E]'
                    : 'bg-[#0F5C6E]/10 text-[#0F5C6E]'
                }`}
              >
                {bleState.status === 'connected' ? (
                  <BluetoothConnected className="h-5 w-5" />
                ) : (
                  <Bluetooth className="h-5 w-5" />
                )}
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">Bluetooth LE Radio Link</h2>
                <p className="text-xs text-[#64748B]">
                  {bleState.status === 'connected'
                    ? `Connected to ${bleState.deviceName}`
                    : bleState.supported
                      ? 'Web Bluetooth GATT with 20-byte MTU chunking'
                      : 'Unavailable in this browser — use Android Chrome or Edge'}
                </p>
              </div>
            </div>
            {bleState.status === 'connected' && (
              <span className="text-xs font-medium text-[#0F766E] whitespace-nowrap">
                Paired
              </span>
            )}
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <span className="block text-xs font-medium text-[#475569] mb-2">GATT UART Profile</span>
              <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-[#F4F6F8] border border-[#E2E6EC]">
                {(
                  [
                    { id: 'nordic', label: 'Nordic UART' },
                    { id: 'hm10', label: 'HM-10 / Serial' },
                    { id: 'custom', label: 'Custom UUID' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setProfile(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                      profile === item.id
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {profile === 'custom' && (
              <div className="grid grid-cols-1 gap-2.5 text-xs">
                <label className="block space-y-1">
                  <span className="text-[#475569]">Service UUID</span>
                  <input
                    type="text"
                    value={customService}
                    onChange={(e) => setCustomService(e.target.value)}
                    className="w-full h-10 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] px-3 font-mono text-[11px] text-[#0F172A]"
                  />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[#475569]">TX Write UUID</span>
                    <input
                      type="text"
                      value={customTx}
                      onChange={(e) => setCustomTx(e.target.value)}
                      className="w-full h-10 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] px-3 font-mono text-[11px] text-[#0F172A]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#475569]">RX Notify UUID</span>
                    <input
                      type="text"
                      value={customRx}
                      onChange={(e) => setCustomRx(e.target.value)}
                      className="w-full h-10 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] px-3 font-mono text-[11px] text-[#0F172A]"
                    />
                  </label>
                </div>
              </div>
            )}

            <p className="text-xs text-[#64748B] font-mono break-all">
              Service: {profile === 'hm10' ? HM10_SERVICE_UUID : profile === 'custom' ? customService : NORDIC_UART_SERVICE_UUID}
            </p>

            {bleState.status === 'connected' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                <div className="rounded-xl bg-[#F4F6F8] p-3">
                  <span className="text-[#64748B] block">TX Packets</span>
                  <span className="mt-0.5 block font-mono font-medium text-[#0F172A] tabular-nums">
                    {bleState.packetsSent}
                  </span>
                </div>
                <div className="rounded-xl bg-[#F4F6F8] p-3">
                  <span className="text-[#64748B] block">TX Bytes</span>
                  <span className="mt-0.5 block font-mono font-medium text-[#0F172A] tabular-nums">
                    {bleState.bytesSent} B
                  </span>
                </div>
                <div className="rounded-xl bg-[#F4F6F8] p-3">
                  <span className="text-[#64748B] block">RX Packets</span>
                  <span className="mt-0.5 block font-mono font-medium text-[#0F172A] tabular-nums">
                    {bleState.packetsReceived}
                  </span>
                </div>
                <div className="rounded-xl bg-[#F4F6F8] p-3">
                  <span className="text-[#64748B] block">RX Bytes</span>
                  <span className="mt-0.5 block font-mono font-medium text-[#0F172A] tabular-nums">
                    {bleState.bytesReceived} B
                  </span>
                </div>
              </div>
            )}

            {bleState.error && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#B91C1C]">
                {bleState.error}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {bleState.status === 'connected' ? (
                <button
                  type="button"
                  onClick={onDisconnectBle}
                  className="h-11 px-5 rounded-xl border border-[#E2E6EC] bg-white hover:bg-[#F4F6F8] text-sm font-medium text-[#0F172A] transition-colors"
                >
                  Disconnect Device
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!bleState.supported || bleState.status === 'scanning' || bleState.status === 'connecting'}
                  onClick={() =>
                    onConnectBle(
                      profile,
                      profile === 'custom'
                        ? { service: customService, tx: customTx, rx: customRx }
                        : undefined,
                    )
                  }
                  className="h-11 px-5 rounded-xl bg-[#0F5C6E] hover:bg-[#0B4654] disabled:bg-[#CBD5E1] disabled:cursor-not-allowed text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
                >
                  <Bluetooth className="h-4 w-4" />
                  {bleState.status === 'scanning'
                    ? 'Scanning...'
                    : bleState.status === 'connecting'
                      ? 'Connecting...'
                      : 'Scan & Pair Bluetooth Device'}
                </button>
              )}
            </div>

            <p className="text-xs text-[#64748B] leading-relaxed pt-2 border-t border-[#E2E6EC]">
              Note: Browser Web Bluetooth operates in Central role, pairing with BLE UART peripherals
              (ESP32, nRF52, HM-10) or a companion Android BLE peripheral service. Direct
              phone-to-phone Bluetooth Classic RFCOMM and Wi-Fi Direct require native Android APK
              permissions.
            </p>
          </div>
        </section>

        {/* Zero-Server Local Channel */}
        <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-[#0F5C6E]/10 text-[#0F5C6E] flex items-center justify-center shrink-0">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Local Radio Channel</h2>
              <p className="text-xs text-[#64748B]">
                Open iTantra in a second browser window on the same channel for instant two-way packet testing
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="block space-y-1.5">
              <span className="font-medium text-[#475569]">Channel ID</span>
              <input
                type="text"
                value={channelName}
                onChange={(e) => onChangeChannelName(e.target.value)}
                className="w-full h-11 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] px-3.5 font-mono text-xs text-[#0F172A]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="font-medium text-[#475569]">Your Callsign ({localSenderId})</span>
              <input
                type="text"
                value={nodeLabel}
                onChange={(e) => onChangeNodeLabel(e.target.value)}
                placeholder="Rescue Unit A"
                className="w-full h-11 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] px-3.5 text-sm text-[#0F172A]"
              />
            </label>
          </div>
        </section>
      </div>

      {/* Right: Receiver Test & Mobile Install / APK Guide */}
      <div className="lg:col-span-5 space-y-6">
        <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
          <h2 className="text-base font-semibold text-[#0F172A]">Test Incoming Playback</h2>
          <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
            Receive a real encoded binary frame in {activeLang.name} ({activeLang.nativeName}) to
            verify CRC-8 decoding, local speech reconstruction, and non-interruptible distress alert
            playback without a second radio.
          </p>

          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => onSimulateIncoming(false)}
              className="w-full h-11 rounded-xl border border-[#E2E6EC] bg-[#F4F6F8] hover:bg-[#E2E6EC] text-sm font-medium text-[#0F172A] flex items-center justify-center gap-2 transition-colors"
            >
              <MessageSquare className="h-4 w-4 text-[#0F5C6E]" />
              Receive Sample {activeLang.name} Packet
            </button>
            <button
              type="button"
              onClick={() => onSimulateIncoming(true)}
              className="w-full h-11 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] text-sm font-medium text-[#B91C1C] flex items-center justify-center gap-2 transition-colors"
            >
              <AlertTriangle className="h-4 w-4" />
              Test Priority SOS Distress Alert
            </button>
          </div>
        </section>

        <section className="rounded-2xl bg-white border border-[#E2E6EC] p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#0F5C6E]/10 text-[#0F5C6E] flex items-center justify-center shrink-0">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Mobile App & Offline APK</h2>
              <p className="text-xs text-[#64748B]">
                Network: {isOnline ? 'Online (offline cache ready)' : 'Offline mode active'}
              </p>
            </div>
          </div>

          <p className="mt-4 text-xs text-[#475569] leading-relaxed">
            iTantra caches all app files locally for <span className="font-medium text-[#0F172A]">Airplane Mode</span> use with zero cloud calls. Always open the <span className="font-medium text-[#0F172A]">published standalone app URL</span> (not the AI Studio editor page) before installing so Android/iOS saves the <span className="font-medium text-[#0F172A]">iTantra</span> name and icon.
          </p>

          <p className="mt-2.5 text-xs text-[#475569]">
            Offline cache:{' '}
            <span className="font-medium text-[#0F766E]">
              {typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller
                ? 'Ready for Airplane Mode'
                : 'Caching on first load (refresh once online)'}
            </span>
          </p>

          {!isInstalled ? (
            <button
              type="button"
              onClick={onOpenInstall}
              className="mt-4 w-full h-11 rounded-xl bg-[#0F5C6E] hover:bg-[#0B4654] text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="h-4 w-4" />
              Download / Install on Mobile
            </button>
          ) : (
            <p className="mt-4 text-xs font-medium text-[#0F766E]">
              Installed as standalone iTantra app.
            </p>
          )}

          <div className="mt-5 pt-4 border-t border-[#E2E6EC] space-y-2 text-xs text-[#64748B]">
            <p className="font-medium text-[#0F172A]">Fastest Android APK Build (Bluetooth + Airplane Mode)</p>
            <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
              <li>Export project to GitHub or ZIP (includes <span className="font-mono text-[#0F172A]">capacitor.config.json</span> set to <span className="font-mono text-[#0F172A]">iTantra</span>).</li>
              <li>Run <span className="font-mono text-[#0F172A]">npm install &amp;&amp; npm run build &amp;&amp; npx cap add android &amp;&amp; npx cap sync</span>.</li>
              <li>Open <span className="font-mono text-[#0F172A]">android/</span> in Android Studio to build the signed offline <span className="font-mono text-[#0F172A]">iTantra.apk</span>.</li>
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
};
