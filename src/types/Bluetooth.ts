// src/types/Bluetooth.ts

export interface BleDevice {
  id: string;
  name: string;
  rssi: number;
}

export enum BluetoothCommand {
  START = 's',
  NEXT = 'w',
  PREVIOUS = 'p',
  RESET = 'r',
  INTENSITY_4f = 'a',
  INTENSITY_3f = 'b',
  INTENSITY_2f = 'c',
}

export interface BluetoothState {
  isConnected: boolean;
  connectedDevice: BleDevice | null;
  discoveredDevices: BleDevice[];
  isScanning: boolean;
  isConnecting: boolean;
  connectionError: string | null;
  scanError: string | null;
}

export const BLUETOOTH_UUIDS = {
  SERVICE_UUID: '4fafc201-1fb5-459e-8fcc-c5c9c331914b',
  COMMAND_UUID: '0688c8a4-5fb6-11eb-ae93-0242ac130002',
  DATA_UUID: 'edd3b4d6-5fb6-11eb-ae93-0242ac130002',
  PPG_UUID: '1a2f5c92-5fb6-11eb-ae93-0242ac130002',
} as const;

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';
