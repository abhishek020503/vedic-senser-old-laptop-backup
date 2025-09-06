// src/store/slices/bluetoothSlice.ts

import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import {
  BleDevice,
  BluetoothState,
  ConnectionStatus,
} from '../../types/Bluetooth';

const initialState: BluetoothState = {
  isConnected: false,
  connectedDevice: null,
  discoveredDevices: [],
  isScanning: false,
  isConnecting: false,
  connectionError: null,
  scanError: null,
};

const bluetoothSlice = createSlice({
  name: 'bluetooth',
  initialState,
  reducers: {
    // Scanning actions
    startScanning: state => {
      state.isScanning = true;
      state.scanError = null;
      state.discoveredDevices = [];
    },
    stopScanning: state => {
      state.isScanning = false;
    },
    setScanError: (state, action: PayloadAction<string>) => {
      state.scanError = action.payload;
      state.isScanning = false;
    },

    // Device discovery
    addDiscoveredDevice: (state, action: PayloadAction<BleDevice>) => {
      const existingIndex = state.discoveredDevices.findIndex(
        device => device.id === action.payload.id,
      );
      if (existingIndex >= 0) {
        // Update existing device (RSSI might change)
        state.discoveredDevices[existingIndex] = action.payload;
      } else {
        // Add new device
        state.discoveredDevices.push(action.payload);
      }
    },
    clearDiscoveredDevices: state => {
      state.discoveredDevices = [];
    },

    // Connection actions
    startConnecting: (state, action: PayloadAction<BleDevice>) => {
      state.isConnecting = true;
      state.connectionError = null;
      state.connectedDevice = action.payload;
    },
    connectionSuccess: (state, action: PayloadAction<BleDevice>) => {
      state.isConnected = true;
      state.isConnecting = false;
      state.connectedDevice = action.payload;
      state.connectionError = null;
      state.isScanning = false;
    },
    connectionFailed: (state, action: PayloadAction<string>) => {
      state.isConnected = false;
      state.isConnecting = false;
      state.connectedDevice = null;
      state.connectionError = action.payload;
    },
    disconnected: state => {
      state.isConnected = false;
      state.isConnecting = false;
      state.connectedDevice = null;
      state.connectionError = null;
    },

    // Clear all errors
    clearErrors: state => {
      state.connectionError = null;
      state.scanError = null;
    },
  },
});

export const {
  startScanning,
  stopScanning,
  setScanError,
  addDiscoveredDevice,
  clearDiscoveredDevices,
  startConnecting,
  connectionSuccess,
  connectionFailed,
  disconnected,
  clearErrors,
} = bluetoothSlice.actions;

export default bluetoothSlice.reducer;

// Selectors
export const selectBluetoothState = (state: { bluetooth: BluetoothState }) =>
  state.bluetooth;
export const selectIsConnected = (state: { bluetooth: BluetoothState }) =>
  state.bluetooth.isConnected;
export const selectConnectedDevice = (state: { bluetooth: BluetoothState }) =>
  state.bluetooth.connectedDevice;
export const selectDiscoveredDevices = (state: { bluetooth: BluetoothState }) =>
  state.bluetooth.discoveredDevices;
export const selectIsScanning = (state: { bluetooth: BluetoothState }) =>
  state.bluetooth.isScanning;
export const selectConnectionStatus = (state: {
  bluetooth: BluetoothState;
}): ConnectionStatus => {
  if (state.bluetooth.isConnected) return 'connected';
  if (state.bluetooth.isConnecting) return 'connecting';
  if (state.bluetooth.connectionError) return 'error';
  return 'disconnected';
};
