import type { BLEConnectionState } from '../types/itantra';
import { chunkPacket } from './codec';

// Standard Nordic UART Service UUID (compatible with nRF Connect, ESP32, Android BLE GATT apps)
export const NORDIC_UART_SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NORDIC_UART_TX_CHAR_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // Write
export const NORDIC_UART_RX_CHAR_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // Notify

// Optional HM-10 / HC-08 serial BLE profile
export const HM10_SERVICE_UUID = '0000ffe0-0000-1000-8000-00805f9b34fb';
export const HM10_CHAR_UUID = '0000ffe1-0000-1000-8000-00805f9b34fb';

interface MinimalBluetoothCharacteristic {
  value?: DataView;
  properties: { write?: boolean; writeWithoutResponse?: boolean; notify?: boolean };
  writeValue: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  startNotifications: () => Promise<MinimalBluetoothCharacteristic>;
  addEventListener: (type: string, listener: EventListener) => void;
  removeEventListener: (type: string, listener: EventListener) => void;
}

interface MinimalBluetoothService {
  getCharacteristic: (uuid: string) => Promise<MinimalBluetoothCharacteristic>;
}

interface MinimalBluetoothGATT {
  connected: boolean;
  connect: () => Promise<MinimalBluetoothGATT>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<MinimalBluetoothService>;
}

interface MinimalBluetoothDevice {
  id: string;
  name?: string;
  gatt?: MinimalBluetoothGATT;
  addEventListener: (type: string, listener: EventListener) => void;
}

interface MinimalNavigatorBluetooth {
  requestDevice: (options: {
    filters?: Array<{ services?: string[]; namePrefix?: string }>;
    acceptAllDevices?: boolean;
    optionalServices?: string[];
  }) => Promise<MinimalBluetoothDevice>;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export class BLEPacketTransport {
  private device: MinimalBluetoothDevice | null = null;
  private txChar: MinimalBluetoothCharacteristic | null = null;
  private rxChar: MinimalBluetoothCharacteristic | null = null;
  private rxBuffer: number[] = [];
  private onPacketCallback: ((frame: Uint8Array) => void) | null = null;
  private onStateChange: ((state: BLEConnectionState) => void) | null = null;

  public state: BLEConnectionState = {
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
  };

  setHandlers(
    onPacket: (frame: Uint8Array) => void,
    onState: (state: BLEConnectionState) => void,
  ): void {
    this.onPacketCallback = onPacket;
    this.onStateChange = onState;
  }

  private emit(): void {
    this.onStateChange?.({ ...this.state });
  }

  private handleDisconnect = (): void => {
    this.txChar = null;
    this.rxChar = null;
    this.rxBuffer = [];
    this.state = {
      ...this.state,
      status: 'disconnected',
      deviceName: null,
      deviceId: null,
      error: null,
    };
    this.emit();
  };

  private handleNotification = (event: Event): void => {
    const target = event.target as unknown as MinimalBluetoothCharacteristic;
    const view = target?.value;
    if (!view) return;
    const chunk = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    this.state.bytesReceived += chunk.length;

    for (let i = 0; i < chunk.length; i++) {
      this.rxBuffer.push(chunk[i]);
    }

    // Reassemble complete iTantra frames: [b0, b1, tsH, tsL, payloadLen, ...payload, crc]
    while (this.rxBuffer.length >= 6) {
      const payloadLen = this.rxBuffer[4];
      const expectedTotal = 5 + payloadLen + 1;
      if (payloadLen > 250) {
        // Out of sync byte, discard leading byte
        this.rxBuffer.shift();
        continue;
      }
      if (this.rxBuffer.length < expectedTotal) break;

      const frame = new Uint8Array(this.rxBuffer.splice(0, expectedTotal));
      this.state.packetsReceived += 1;
      this.emit();
      this.onPacketCallback?.(frame);
    }
  };

  async connect(profile: 'nordic' | 'hm10' | 'custom' = 'nordic', customUuids?: {
    service: string;
    tx: string;
    rx: string;
  }): Promise<boolean> {
    if (!isWebBluetoothSupported()) {
      this.state = {
        ...this.state,
        status: 'error',
        error: 'Web Bluetooth is unavailable in this browser. Use Android Chrome or Desktop Chrome/Edge.',
      };
      this.emit();
      return false;
    }

    const serviceUuid =
      profile === 'hm10'
        ? HM10_SERVICE_UUID
        : profile === 'custom' && customUuids?.service
          ? customUuids.service.trim()
          : NORDIC_UART_SERVICE_UUID;
    const txUuid =
      profile === 'hm10'
        ? HM10_CHAR_UUID
        : profile === 'custom' && customUuids?.tx
          ? customUuids.tx.trim()
          : NORDIC_UART_TX_CHAR_UUID;
    const rxUuid =
      profile === 'hm10'
        ? HM10_CHAR_UUID
        : profile === 'custom' && customUuids?.rx
          ? customUuids.rx.trim()
          : NORDIC_UART_RX_CHAR_UUID;

    try {
      this.state = { ...this.state, status: 'scanning', error: null, serviceUuid, txCharUuid: txUuid, rxCharUuid: rxUuid };
      this.emit();

      const bt = (navigator as unknown as { bluetooth: MinimalNavigatorBluetooth }).bluetooth;
      const device = await bt.requestDevice({
        acceptAllDevices: true,
        optionalServices: [serviceUuid, NORDIC_UART_SERVICE_UUID, HM10_SERVICE_UUID],
      });

      this.device = device;
      this.device.addEventListener('gattserverdisconnected', this.handleDisconnect);

      this.state = {
        ...this.state,
        status: 'connecting',
        deviceName: device.name || 'Paired BLE Device',
        deviceId: device.id,
      };
      this.emit();

      if (!device.gatt) {
        throw new Error('Selected device does not expose a GATT server.');
      }

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(serviceUuid);
      const txChar = await service.getCharacteristic(txUuid);
      const rxChar = txUuid === rxUuid ? txChar : await service.getCharacteristic(rxUuid);

      this.txChar = txChar;
      this.rxChar = rxChar;

      if (rxChar.properties.notify) {
        await rxChar.startNotifications();
        rxChar.addEventListener('characteristicvaluechanged', this.handleNotification);
      }

      this.state = {
        ...this.state,
        status: 'connected',
        error: null,
      };
      this.emit();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bluetooth connection failed.';
      // Silent cancel shouldn't look like a crash
      if (msg.toLowerCase().includes('cancel')) {
        this.state = { ...this.state, status: 'disconnected', error: null };
      } else {
        this.state = { ...this.state, status: 'error', error: msg };
      }
      this.emit();
      return false;
    }
  }

  disconnect(): void {
    try {
      if (this.rxChar) {
        this.rxChar.removeEventListener('characteristicvaluechanged', this.handleNotification);
      }
      if (this.device?.gatt?.connected) {
        this.device.gatt.disconnect();
      }
    } catch {
      // Ignore disconnect errors
    }
    this.handleDisconnect();
  }

  async sendPacket(frame: Uint8Array): Promise<boolean> {
    if (!this.txChar || this.state.status !== 'connected') {
      return false;
    }
    try {
      const chunks = chunkPacket(frame, 20);
      for (const chunk of chunks) {
        const copy = new Uint8Array(chunk);
        if (this.txChar.properties.writeWithoutResponse && this.txChar.writeValueWithoutResponse) {
          await this.txChar.writeValueWithoutResponse(copy);
        } else {
          await this.txChar.writeValue(copy);
        }
      }
      this.state.bytesSent += frame.length;
      this.state.packetsSent += 1;
      this.emit();
      return true;
    } catch (err) {
      this.state.error = err instanceof Error ? err.message : 'Failed to write BLE packet.';
      this.emit();
      return false;
    }
  }
}

export interface BroadcastPacketPayload {
  kind: 'packet';
  senderId: string;
  senderLabel: string;
  channel: string;
  frame: number[];
  durationSec: number;
}

export class LocalBroadcastTransport {
  private bc: BroadcastChannel | null = null;
  private channelName = 'itantra-mesh-ch1';
  public readonly senderId: string;

  constructor() {
    this.senderId = `node-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  start(channelName: string, onPacket: (frame: Uint8Array, senderLabel: string, durationSec: number) => void): void {
    this.stop();
    this.channelName = channelName || 'itantra-mesh-ch1';
    if (typeof BroadcastChannel === 'undefined') return;
    this.bc = new BroadcastChannel(this.channelName);
    this.bc.onmessage = (event: MessageEvent<BroadcastPacketPayload>) => {
      const data = event.data;
      if (!data || data.kind !== 'packet' || data.senderId === this.senderId) return;
      onPacket(new Uint8Array(data.frame), data.senderLabel, data.durationSec || 2.0);
    };
  }

  send(frame: Uint8Array, senderLabel: string, durationSec: number): boolean {
    if (!this.bc) return false;
    const msg: BroadcastPacketPayload = {
      kind: 'packet',
      senderId: this.senderId,
      senderLabel,
      channel: this.channelName,
      frame: Array.from(frame),
      durationSec,
    };
    this.bc.postMessage(msg);
    return true;
  }

  stop(): void {
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
  }
}
