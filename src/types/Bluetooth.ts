// src/types/Bluetooth.ts

export interface BleDevice {
  id: string;
  name: string;
  rssi: number;
}

// 🎯 3-Sensor Interference Device Commands
// Commands send character values: 'a', 'b', 'c', 'd', 'e', 'w', 'p', 'r'
export enum BluetoothCommand {
  VAT = 'a', // Reads only VAT sensor - sends "a" (base64: YQ==)
  PIT = 'b', // Reads only PIT sensor - sends "b" (base64: Yg==)
  KAF = 'c', // Reads only KAF sensor - sends "c" (base64: Yw==)
  ALL_THREE = 'd', // Reads from all three sensors - sends "d" (base64: ZA==)
  OFF = 'e', // Switches off the device - DO NOT CALL (kept for reference only)
  NEXT = 'w', // Move to next position - sends "w" (base64: dw==)
  PREVIOUS = 'p', // Move to previous position - sends "p" (base64: cA==)
  RESET = 'r', // Reset device - sends "r" (base64: cg==)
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
  SERVICE_UUID: '12345678-1234-5678-9abc-def012345678', // Service UUID from C code: BT_UUID_128_ENCODE(0x12345678, 0x1234, 0x5678, 0x9abc, 0xdef012345678)
  DATA_CHARACTERISTIC_UUID: '12345678-1234-5678-9abc-def012345679', // Characteristic UUID from C code: BT_UUID_128_ENCODE(0x12345678, 0x1234, 0x5678, 0x9abc, 0xdef012345679)
} as const;

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';
