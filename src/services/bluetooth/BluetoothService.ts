// src/services/bluetooth/BluetoothService.ts - Enhanced with Reading Capture

import {
  BleManager,
  Device,
  Characteristic,
  Subscription,
} from 'react-native-ble-plx';
import { Platform, Alert } from 'react-native';
import { PERMISSIONS, request, RESULTS } from 'react-native-permissions';
import {
  BleDevice,
  BluetoothCommand,
  BLUETOOTH_UUIDS,
} from '../../types/Bluetooth';
import { NaadiReading, PpgReading, Position } from '../../types/Readings';
import { store } from '../../store';
import {
  addNaadiReading,
  addPpgReading,
  stopCapture,
  setCurrentPosition,
} from '../../store/slices/readingSlice';

export class BluetoothService {
  private static instance: BluetoothService;
  private bleManager: BleManager;
  private connectedDevice: Device | null = null;
  private commandCharacteristic: Characteristic | null = null;
  private dataCharacteristic: Characteristic | null = null;
  private ppgCharacteristic: Characteristic | null = null;
  private dataSubscription: Subscription | null = null;
  private ppgSubscription: Subscription | null = null;

  // 🎯 CORE STATE: Position and capture management (matching Flutter)
  private currentPosition: Position = 'vat';
  private isCapturing: boolean = false;
  private readingCounts = { vat: 0, pit: 0, kaf: 0 };
  private readonly TARGET_READINGS_PER_POSITION = 30; // Naadi readings per position
  
  // 🎯 PPG BATCHING: Performance optimization for high-frequency data
  private ppgBatch: PpgReading[] = [];
  private readonly PPG_BATCH_SIZE = 1000; // Batch 1000 PPG readings at a time for better performance
  private readonly PPG_TARGET_PER_POSITION = 5000; // 5k PPG readings per position
  private ppgBatchTimer: any = null;
  private ppgReadingCounts = { vat: 0, pit: 0, kaf: 0 }; // Track PPG readings per position

  private constructor() {
    this.bleManager = new BleManager();
  }

  public static getInstance(): BluetoothService {
    if (!BluetoothService.instance) {
      BluetoothService.instance = new BluetoothService();
    }
    return BluetoothService.instance;
  }

  // Permission handling
  async requestPermissions(): Promise<boolean> {
    try {
      if (Platform.OS === 'android') {
        const permissions = [
          PERMISSIONS.ANDROID.BLUETOOTH_SCAN,
          PERMISSIONS.ANDROID.BLUETOOTH_CONNECT,
          PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION,
        ];

        const results = await Promise.all(
          permissions.map(permission => request(permission)),
        );
        const allGranted = results.every(result => result === RESULTS.GRANTED);

        if (!allGranted) {
          Alert.alert(
            'Permissions Required',
            'Bluetooth and location permissions are required to scan for devices.',
          );
          return false;
        }
      } else {
        const bluetoothPermission = await request(PERMISSIONS.IOS.BLUETOOTH);
        if (bluetoothPermission !== RESULTS.GRANTED) {
          Alert.alert(
            'Bluetooth Permission Required',
            'Bluetooth permission is required to connect to VPKx devices.',
          );
          return false;
        }
      }

      return true;
    } catch (error) {
      console.error('Permission request error:', error);
      return false;
    }
  }

  async checkBluetoothState(): Promise<boolean> {
    try {
      const state = await this.bleManager.state();
      console.log('Bluetooth state:', state);

      if (state !== 'PoweredOn') {
        Alert.alert(
          'Bluetooth Required',
          'Please enable Bluetooth to scan for VPKx devices.',
        );
        return false;
      }

      return true;
    } catch (error) {
      console.error('Bluetooth state check error:', error);
      return false;
    }
  }

  // Device scanning
  async startScanning(
    onDeviceFound: (device: BleDevice) => void,
    onError: (error: string) => void,
  ): Promise<void> {
    try {
      console.log('🔍 Starting BLE scan for VPKx devices...');

      this.bleManager.startDeviceScan(
        null,
        { allowDuplicates: true },
        (error, device) => {
          if (error) {
            console.error('❌ Scan error:', error);
            onError(`Scan error: ${error.message}`);
            return;
          }

          if (device && device.name && device.name.includes('NADI')) {
            const bleDevice: BleDevice = {
              id: device.id,
              name:
                device.name ||
                device.localName ||
                `Device-${device.id.substring(0, 8)}`,
              rssi: device.rssi || -100,
            };

            console.log('✅ VPKx device found:', bleDevice);
            onDeviceFound(bleDevice);
          }
        },
      );

      // Auto-stop scanning after 30 seconds
      setTimeout(() => {
        this.stopScanning();
      }, 30000);
    } catch (error) {
      console.error('❌ Start scanning error:', error);
      onError(`Failed to start scanning: ${error}`);
    }
  }

  async stopScanning(): Promise<void> {
    try {
      await this.bleManager.stopDeviceScan();
      console.log('⏹️ Stopped BLE scanning');
    } catch (error) {
      console.error('❌ Stop scanning error:', error);
    }
  }

  // Device connection
  async connectToDevice(
    deviceId: string,
    onSuccess: (device: BleDevice) => void,
    onError: (error: string) => void,
  ): Promise<void> {
    try {
      console.log('🔗 Connecting to device:', deviceId);

      await this.stopScanning();
      const device = await this.bleManager.connectToDevice(deviceId, {
        timeout: 15000,
      });

      this.connectedDevice = device;
      console.log('✅ Connected to device:', device.name);

      await this.setupCharacteristics(device);

      // 🎯 IMPORTANT: Send reset command on connection (matching Flutter)
      await this.sendCommand(BluetoothCommand.RESET);

      const bleDevice: BleDevice = {
        id: device.id,
        name: device.name || 'VPKx Device',
        rssi: 0,
      };

      onSuccess(bleDevice);
    } catch (error) {
      console.error('❌ Connection error:', error);
      this.connectedDevice = null;
      onError(`Failed to connect: ${error}`);
    }
  }

  private async setupCharacteristics(device: Device): Promise<void> {
    try {
      console.log('🔧 Discovering services and characteristics...');

      await device.discoverAllServicesAndCharacteristics();
      const services = await device.services();
      const targetService = services.find(
        service =>
          service.uuid.toLowerCase() ===
          BLUETOOTH_UUIDS.SERVICE_UUID.toLowerCase(),
      );

      if (!targetService) {
        throw new Error('VPKx service not found');
      }

      const characteristics = await targetService.characteristics();

      for (const char of characteristics) {
        const uuid = char.uuid.toLowerCase();

        if (uuid === BLUETOOTH_UUIDS.COMMAND_UUID.toLowerCase()) {
          this.commandCharacteristic = char;
          console.log('✅ Found command characteristic');
        } else if (uuid === BLUETOOTH_UUIDS.DATA_UUID.toLowerCase()) {
          this.dataCharacteristic = char;
          console.log('✅ Found data characteristic');
        } else if (uuid === BLUETOOTH_UUIDS.PPG_UUID.toLowerCase()) {
          this.ppgCharacteristic = char;
          console.log('✅ Found PPG characteristic');
        }
      }

      if (!this.commandCharacteristic) {
        throw new Error('Command characteristic not found');
      }

      // Setup data notifications
      if (this.dataCharacteristic) {
        await this.setupDataNotifications();
      }

      if (this.ppgCharacteristic) {
        await this.setupPpgNotifications();
      }

      console.log('✅ Characteristics setup complete');
    } catch (error) {
      console.error('❌ Setup characteristics error:', error);
      throw error;
    }
  }

  private async setupDataNotifications(): Promise<void> {
    if (!this.dataCharacteristic) return;

    try {
      this.dataSubscription = this.dataCharacteristic.monitor(
        (error, characteristic) => {
          if (error) {
            console.error('❌ Data notification error:', error);
            return;
          }

          if (characteristic?.value) {
            this.handleNaadiData(characteristic.value);
          }
        },
      );

      // Naadi data notifications enabled
    } catch (error) {
      console.error('❌ Setup data notifications error:', error);
    }
  }

  private async setupPpgNotifications(): Promise<void> {
    if (!this.ppgCharacteristic) return;

    try {
      this.ppgSubscription = this.ppgCharacteristic.monitor(
        (error, characteristic) => {
          if (error) {
            console.error('❌ PPG notification error:', error);
            return;
          }

          if (characteristic?.value) {
            this.handlePpgData(characteristic.value);
          }
        },
      );

      console.log('✅ PPG data notifications enabled');
    } catch (error) {
      console.error('❌ Setup PPG notifications error:', error);
    }
  }

  // 🎯 CORE: Naadi Data Processing (matching Flutter multi-format parsing)
  private handleNaadiData(base64Data: string): void {
    if (!this.isCapturing) {
      return; // Only process when capturing
    }

    try {
      const decoded = atob(base64Data);
      this.processNaadiDataFromDecoded(decoded);
    } catch (error) {
      // No logging for maximum performance
    }
  }

  // 🎯 CORE: Process Naadi data from already decoded string (performance optimization)
  private processNaadiDataFromDecoded(decoded: string): void {
    try {
      let parsedData: number[] | null = null;

      // Method 1: Check for NAADI: prefix
      if (decoded.startsWith('NAADI:')) {
        const jsonStr = decoded.substring(6);
        try {
          const parsed = JSON.parse(jsonStr);
          if (Array.isArray(parsed) && parsed.length >= 4) {
            parsedData = parsed.map(v => Number(v));
          }
        } catch (e) {
          // No logging for maximum performance
        }
      }

      // Method 2: Direct JSON array [vat,pit,kaf,pressure]
      if (!parsedData && decoded.startsWith('[') && decoded.endsWith(']')) {
        try {
          const parsed = JSON.parse(decoded);
          if (Array.isArray(parsed) && parsed.length >= 4) {
            parsedData = parsed.map(v => Number(v));
          }
        } catch (e) {
          // No logging for maximum performance
        }
      }

      // Method 3: Comma-separated values
      if (!parsedData && decoded.includes(',')) {
        const parts = decoded.split(',').map(s => parseFloat(s.trim()));
        if (parts.length >= 4 && parts.every(v => !isNaN(v))) {
          parsedData = parts;
        }
      }

      // Method 4: Space-separated values
      if (!parsedData && decoded.includes(' ')) {
        const parts = decoded
          .split(' ')
          .filter(s => s)
          .map(s => parseFloat(s.trim()));
        if (parts.length >= 4 && parts.every(v => !isNaN(v))) {
          parsedData = parts;
        }
      }

      if (parsedData && parsedData.length >= 4) {
        this.processNaadiReading(parsedData);
      }
    } catch (error) {
      // No logging for maximum performance
    }
  }

  // 🎯 CORE: Process Naadi Reading (matching Flutter _processNaadiReading)
  private processNaadiReading(values: number[]): void {
    if (values.length < 4) return;

    const [vat, pit, kaf, pressure] = values;

    // Create reading for CURRENT position only (matching Flutter logic)
    let metricName: Position;
    let amount: number;

    switch (this.currentPosition) {
      case 'vat':
        metricName = 'vat';
        amount = vat;
        break;
      case 'pit':
        metricName = 'pit';
        amount = pit;
        break;
      case 'kaf':
        metricName = 'kaf';
        amount = kaf;
        break;
      default:
        return; // Unknown position, skip processing
    }

    const reading: NaadiReading = {
      metricName,
      amount,
      timestamp: Date.now(),
      pressure,
    };

    // Dispatch to Redux store
    store.dispatch(addNaadiReading(reading));

    // Update local count
    this.readingCounts[this.currentPosition]++;

    // 🎯 AUTO-STOP: Stop capture at 30 readings (matching Flutter)
    if (
      this.readingCounts[this.currentPosition] >=
      this.TARGET_READINGS_PER_POSITION
    ) {
      this.stopCaptureInternal();
      store.dispatch(stopCapture());
      // No logging for maximum performance
    }
  }

  // 🎯 CORE: PPG Data Processing (high-frequency with batching)
  private handlePpgData(base64Data: string): void {
    if (!this.isCapturing) {
      return; // Only process when capturing
    }

    try {
      const decoded = atob(base64Data);

      // Check if this might be Naadi data first
      if (
        decoded.startsWith('NAADI:') ||
        (decoded.includes(',') && decoded.split(',').length >= 4)
      ) {
        // Process as Naadi data directly (avoid double decoding)
        this.processNaadiDataFromDecoded(decoded);
        return;
      }

      // Process as PPG data
      let ppgValue: number | null = null;

      // Try direct parsing
      ppgValue = parseFloat(decoded);

      if (ppgValue !== null && !isNaN(ppgValue) && isFinite(ppgValue)) {
        const ppgReading: PpgReading = {
          position: this.currentPosition,
          values: [ppgValue], // Single value per reading
          timestamp: Date.now(),
        };

        // Add to batch instead of dispatching immediately
        this.ppgBatch.push(ppgReading);
        
        // Update PPG count for current position
        this.ppgReadingCounts[this.currentPosition]++;
        
        // Process batch when it reaches the batch size
        if (this.ppgBatch.length >= this.PPG_BATCH_SIZE) {
          this.flushPpgBatch();
        }
        
        // 🎯 AUTO-STOP: Stop capture when PPG target is reached (if Naadi also complete)
        if (this.ppgReadingCounts[this.currentPosition] >= this.PPG_TARGET_PER_POSITION &&
            this.readingCounts[this.currentPosition] >= this.TARGET_READINGS_PER_POSITION) {
          this.stopCaptureInternal();
          store.dispatch(stopCapture());
        }
      }
    } catch (error) {
      // No logging for maximum performance
    }
  }

  // 🎯 PPG BATCHING: Flush accumulated PPG readings to Redux
  private flushPpgBatch(): void {
    if (this.ppgBatch.length === 0) return;

    // Dispatch all batched readings at once
    this.ppgBatch.forEach(reading => {
      store.dispatch(addPpgReading(reading));
    });

    // Clear the batch
    this.ppgBatch = [];
  }

  // 🎯 PPG BATCHING: Start periodic flush timer
  private startPpgBatchTimer(): void {
    if (this.ppgBatchTimer) {
      clearInterval(this.ppgBatchTimer);
    }
    
    // Flush batch every 500ms to ensure data doesn't get stuck
    this.ppgBatchTimer = setInterval(() => {
      this.flushPpgBatch();
    }, 500);
  }

  // 🎯 PPG BATCHING: Stop periodic flush timer
  private stopPpgBatchTimer(): void {
    if (this.ppgBatchTimer) {
      clearInterval(this.ppgBatchTimer);
      this.ppgBatchTimer = null;
    }
  }

  // 🎯 CORE: Command handling (matching Flutter)
  async sendCommand(command: BluetoothCommand): Promise<void> {
    if (!this.commandCharacteristic) {
      throw new Error('Not connected to device');
    }

    try {
      const commandData = btoa(command);
      await this.commandCharacteristic.writeWithResponse(commandData);
      // No logging for maximum performance

      // Handle command effects
      this.handleCommandSent(command);
    } catch (error) {
      // No logging for maximum performance
      throw new Error(`Failed to send command: ${error}`);
    }
  }

  private handleCommandSent(command: BluetoothCommand): void {
    switch (command) {
      case BluetoothCommand.START:
        this.startCaptureInternal();
        break;
      case BluetoothCommand.RESET:
        this.resetStateInternal();
        break;
      case BluetoothCommand.NEXT:
      case BluetoothCommand.PREVIOUS:
        // Position changes handled by UI
        break;
      case BluetoothCommand.INTENSITY_4f:
      case BluetoothCommand.INTENSITY_3f:
      case BluetoothCommand.INTENSITY_2f:
        // Intensity changes - no internal state changes needed
        // No logging for maximum performance
        break;
    }
  }

  // 🎯 CORE: Capture Control
  public async startCapture(): Promise<void> {
    if (
      this.readingCounts[this.currentPosition] >=
      this.TARGET_READINGS_PER_POSITION
    ) {
      throw new Error(
        `${this.currentPosition.toUpperCase()} already has ${
          this.TARGET_READINGS_PER_POSITION
        } readings. Reset position to retake.`,
      );
    }

    await this.sendCommand(BluetoothCommand.START);
  }

  private startCaptureInternal(): void {
    this.isCapturing = true;
    this.startPpgBatchTimer(); // Start PPG batching timer
  }

  public stopCaptureInternal(): void {
    this.isCapturing = false;
    this.flushPpgBatch(); // Flush any remaining PPG data
    this.stopPpgBatchTimer(); // Stop PPG batching timer
  }

  // 🎯 CORE: Position Management
  public setCurrentPosition(position: Position): void {
    this.currentPosition = position;
    console.log(
      `📍 BluetoothService position changed to ${position.toUpperCase()}`,
    );
    // Don't dispatch here - let the screen handle Redux updates
  }

  public getCurrentPosition(): Position {
    return this.currentPosition;
  }

  public getCurrentPositionReadingCount(): number {
    return this.readingCounts[this.currentPosition];
  }

  // 🎯 NEW: Sync position with Redux store
  public syncPositionWithStore(position: Position): void {
    this.currentPosition = position;
    console.log(
      `🔄 BluetoothService synced to position: ${position.toUpperCase()}`,
    );
  }

  // 🎯 CORE: Reset Operations
  public async resetDevice(): Promise<void> {
    await this.sendCommand(BluetoothCommand.RESET);
  }

  private resetStateInternal(): void {
    this.isCapturing = false;
    this.currentPosition = 'vat';
    this.readingCounts = { vat: 0, pit: 0, kaf: 0 };
    this.ppgReadingCounts = { vat: 0, pit: 0, kaf: 0 }; // Reset PPG counts
    this.flushPpgBatch(); // Flush any remaining PPG data
    this.stopPpgBatchTimer(); // Stop PPG batching timer
  }

  public resetPositionReadingCount(position: Position): void {
    this.readingCounts[position] = 0;
    this.ppgReadingCounts[position] = 0; // Also reset PPG count for position
  }

  public resetAllReadingCounts(): void {
    this.readingCounts = { vat: 0, pit: 0, kaf: 0 } as Record<Position, number>;
    this.ppgReadingCounts = { vat: 0, pit: 0, kaf: 0 } as Record<Position, number>; // Also reset PPG counts
  }

  // Status methods
  isConnected(): boolean {
    return this.connectedDevice !== null;
  }

  getConnectedDevice(): Device | null {
    return this.connectedDevice;
  }

  isCurrentlyCapturing(): boolean {
    return this.isCapturing;
  }

  // Disconnect and cleanup
  async disconnect(): Promise<void> {
    try {
      this.dataSubscription?.remove();
      this.ppgSubscription?.remove();

      if (this.connectedDevice) {
        await this.connectedDevice.cancelConnection();
        this.connectedDevice = null;
      }

      this.commandCharacteristic = null;
      this.dataCharacteristic = null;
      this.ppgCharacteristic = null;
      this.dataSubscription = null;
      this.ppgSubscription = null;

      this.resetStateInternal();
    } catch (error) {
      console.error('❌ Disconnect error:', error);
    }
  }

  destroy(): void {
    this.disconnect();
    this.bleManager.destroy();
  }
}
