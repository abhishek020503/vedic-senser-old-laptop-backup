// src/services/bluetooth/BluetoothService.ts - Enhanced with Reading Capture

import {
  BleManager,
  Device,
  Characteristic,
  Subscription,
} from 'react-native-ble-plx';
import {
  BleDevice,
  BluetoothCommand,
  BLUETOOTH_UUIDS,
} from '../../types/Bluetooth';
import { PpgReading, Position } from '../../types/Readings';
import { store } from '../../store';
import {
  addPpgReading,
  stopCapture,
  setCurrentPosition,
} from '../../store/slices/readingSlice';
import {
  disconnected,
  clearDiscoveredDevices,
} from '../../store/slices/bluetoothSlice';
import {
  requestBluetoothPermissions,
  checkBluetoothState as checkBluetoothStateHelper,
  convertToBase64,
} from '../../utils/helper';

export class BluetoothService {
  private static instance: BluetoothService;
  private bleManager: BleManager;
  private connectedDevice: Device | null = null;
  private dataCharacteristic: Characteristic | null = null; // Single characteristic for commands and PPG data
  private dataSubscription: Subscription | null = null; // Single subscription for PPG data
  private disconnectionSubscription: Subscription | null = null; // Listener for device disconnection

  // 🎯 CORE STATE: Position and capture management (matching Flutter)
  private currentPosition: Position = 'vat';
  private isCapturing: boolean = false;
  // Note: Naadi readings removed - only PPG readings are captured now
  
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

  // Permission handling - delegates to helper utility
  async requestPermissions(): Promise<boolean> {
    return requestBluetoothPermissions();
  }

  // Bluetooth state check - delegates to helper utility
  async checkBluetoothState(): Promise<boolean> {
    return checkBluetoothStateHelper(this.bleManager);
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

      // 🎯 SETUP DISCONNECTION LISTENER - Handle unexpected disconnections
      this.setupDisconnectionListener(device);

      await this.setupCharacteristics(device);

      console.log('✅ Characteristics setup complete');
      console.log('👂 Listening for incoming data from device (no initialization command sent)...');

      // 🎯 TEMPORARILY DISABLED: Commented out to observe incoming data without sending commands
      // // 🎯 IMPORTANT: Send VAT command on connection to initialize device
      // // Add small delay to ensure notifications are fully set up
      // await new Promise<void>(resolve => setTimeout(() => resolve(), 200));
      // 
      // // Wrap in try-catch with detailed error handling to prevent crashes
      // try {
      //   console.log('📤 Attempting to send initialization command (VAT = 1)...');
      //   await this.sendCommand(BluetoothCommand.VAT);
      //   console.log('✅ Initialization command sent successfully');
      // } catch (commandError) {
      //   const errorMessage = commandError instanceof Error ? commandError.message : String(commandError);
      //   const errorStack = commandError instanceof Error ? commandError.stack : 'No stack trace';
      //   
      //   console.error('❌ Failed to send initialization command');
      //   console.error('Error message:', errorMessage);
      //   console.error('Error stack:', errorStack);
      //   console.error('Full error object:', JSON.stringify(commandError, Object.getOwnPropertyNames(commandError)));
      //   
      //   // Continue with connection even if command fails - don't crash the app
      //   console.warn('⚠️ Continuing connection despite command failure');
      // }

      const bleDevice: BleDevice = {
        id: device.id,
        name: device.name || 'VPKx Device',
        rssi: 0,
      };

      console.log('✅ Connection process complete, calling onSuccess');
      onSuccess(bleDevice);
    } catch (error) {
      console.error('❌ Connection error:', error);
      // Clean up on connection failure
      await this.handleDisconnection('Connection failed');
      onError(`Failed to connect: ${error}`);
    }
  }

  // 🎯 NEW: Setup disconnection listener to detect unexpected disconnections
  private setupDisconnectionListener(device: Device): void {
    // Remove existing listener if any
    if (this.disconnectionSubscription) {
      this.disconnectionSubscription.remove();
      this.disconnectionSubscription = null;
    }

    try {
      // Monitor device connection state
      this.disconnectionSubscription = device.onDisconnected((error, device) => {
        console.warn('⚠️ Device disconnected unexpectedly');
        if (error) {
          console.error('❌ Disconnection error:', error);
        }
        console.log('📱 Disconnected device:', device?.id);
        
        // Handle disconnection gracefully
        this.handleDisconnection(
          error?.message || 'Device disconnected unexpectedly',
        );
      });

      console.log('✅ Disconnection listener setup complete');
    } catch (error) {
      console.error('❌ Failed to setup disconnection listener:', error);
      // Continue even if listener setup fails - we'll handle errors in operations
    }
  }

  // 🎯 NEW: Handle disconnection gracefully (called for both expected and unexpected disconnections)
  private async handleDisconnection(reason: string = 'Device disconnected'): Promise<void> {
    try {
      console.log('🔄 Handling disconnection:', reason);

      // Stop capture if active
      if (this.isCapturing) {
        this.stopCaptureInternal();
        store.dispatch(stopCapture());
      }

      // Clean up subscriptions
      if (this.dataSubscription) {
        try {
          this.dataSubscription.remove();
        } catch (e) {
          console.warn('⚠️ Error removing data subscription:', e);
        }
        this.dataSubscription = null;
      }

      if (this.disconnectionSubscription) {
        try {
          this.disconnectionSubscription.remove();
        } catch (e) {
          console.warn('⚠️ Error removing disconnection subscription:', e);
        }
        this.disconnectionSubscription = null;
      }

      // Clean up device connection
      if (this.connectedDevice) {
        try {
          // Check if device is still connected before canceling
          const isConnected = await this.connectedDevice.isConnected();
          if (isConnected) {
            await this.connectedDevice.cancelConnection();
          }
        } catch (e) {
          // Device might already be disconnected, ignore error
          console.warn('⚠️ Error canceling connection (device may already be disconnected):', e);
        }
        this.connectedDevice = null;
      }

      // Clear characteristics
      this.dataCharacteristic = null;

      // Reset internal state
      this.resetStateInternal();

      // 🎯 CLEAR CACHE: Clear discovered devices from Redux state
      // This ensures the device will appear in scan results next time
      store.dispatch(clearDiscoveredDevices());

      // Update Redux state
      store.dispatch(disconnected());

      // 🎯 CLEAR BLE MANAGER CACHE: Invalidate device cache so it can be scanned again
      try {
        // Cancel any pending connections to clear the device from BLE manager cache
        if (this.bleManager) {
          // Stop any ongoing scans
          await this.bleManager.stopDeviceScan();
          
          // Note: react-native-ble-plx doesn't have explicit cache clearing,
          // but canceling connection and stopping scan should allow device to be discovered again
          console.log('✅ BLE manager cache cleared');
        }
      } catch (cacheError) {
        console.warn('⚠️ Error clearing BLE cache:', cacheError);
        // Non-critical - continue with disconnection
      }

      console.log('✅ Disconnection handled successfully');
    } catch (error) {
      console.error('❌ Error in handleDisconnection:', error);
      // Still update Redux state even if cleanup fails
      store.dispatch(disconnected());
    }
  }

  private async setupCharacteristics(device: Device): Promise<void> {
    try {
      console.log('🔧 Discovering services and characteristics...');
      console.log('🔧 Looking for service UUID:', BLUETOOTH_UUIDS.SERVICE_UUID);
      console.log('🔧 Looking for characteristic UUID:', BLUETOOTH_UUIDS.DATA_CHARACTERISTIC_UUID);

      await device.discoverAllServicesAndCharacteristics();
      const services = await device.services();
      
      console.log('🔧 Found services:', services.length);
      services.forEach((service, index) => {
        console.log(`  Service ${index + 1}: ${service.uuid}`);
      });

      const targetService = services.find(
        service =>
          service.uuid.toLowerCase() ===
          BLUETOOTH_UUIDS.SERVICE_UUID.toLowerCase(),
      );

      if (!targetService) {
        console.error('❌ Target service not found!');
        console.error('Expected UUID:', BLUETOOTH_UUIDS.SERVICE_UUID.toLowerCase());
        throw new Error('VPKx service not found');
      }

      console.log('✅ Found target service:', targetService.uuid);
      const characteristics = await targetService.characteristics();
      
      console.log('🔧 Found characteristics:', characteristics.length);
      characteristics.forEach((char, index) => {
        console.log(`  Characteristic ${index + 1}: ${char.uuid}`);
      });

      // Find the single data characteristic (handles commands and PPG data)
      this.dataCharacteristic = null; // Reset before searching
      for (const char of characteristics) {
        const uuid = char.uuid.toLowerCase();
        console.log(`🔍 Checking characteristic: ${uuid} vs ${BLUETOOTH_UUIDS.DATA_CHARACTERISTIC_UUID.toLowerCase()}`);

        if (uuid === BLUETOOTH_UUIDS.DATA_CHARACTERISTIC_UUID.toLowerCase()) {
          this.dataCharacteristic = char;
          console.log('✅ Found data characteristic (commands and PPG data)');
          console.log('Characteristic properties:', {
            uuid: char.uuid,
            isReadable: char.isReadable,
            isWritableWithResponse: char.isWritableWithResponse,
            isWritableWithoutResponse: char.isWritableWithoutResponse,
            isNotifiable: char.isNotifiable,
            isIndicatable: char.isIndicatable,
          });
          break;
        }
      }

      if (!this.dataCharacteristic) {
        console.error('❌ Data characteristic not found!');
        console.error('Expected UUID:', BLUETOOTH_UUIDS.DATA_CHARACTERISTIC_UUID.toLowerCase());
        console.error('Available characteristics:', characteristics.map(c => c.uuid));
        throw new Error('Data characteristic not found');
      }
      
      console.log('✅ dataCharacteristic is now set:', !!this.dataCharacteristic);

      // Setup data notifications for PPG readings
      // Only setup if characteristic supports notifications
      if (this.dataCharacteristic.isNotifiable || this.dataCharacteristic.isIndicatable) {
        console.log('📡 Setting up data notifications...');
        await this.setupDataNotifications();
      } else {
        console.warn('⚠️ Characteristic does not support notifications - data reception may not work');
      }

      console.log('✅ Characteristics setup complete');
    } catch (error) {
      console.error('❌ Setup characteristics error:', error);
      throw error;
    }
  }

  private async setupDataNotifications(): Promise<void> {
    if (!this.dataCharacteristic) {
      console.error('❌ Cannot setup notifications: dataCharacteristic is null');
      return;
    }

    // Check if device is still connected
    if (!this.connectedDevice) {
      console.error('❌ Cannot setup notifications: device not connected');
      return;
    }

    try {
      // Verify device is still connected
      const isConnected = await this.connectedDevice.isConnected();
      if (!isConnected) {
        console.warn('⚠️ Device disconnected before setting up notifications');
        await this.handleDisconnection('Device disconnected during notification setup');
        return;
      }

      console.log('🔔 Setting up data notifications...');
      
      // Single subscription handles PPG data
      // The monitor() method automatically enables notifications
      // Wrap callback in try-catch to prevent crashes
      this.dataSubscription = this.dataCharacteristic.monitor(
        (error, characteristic) => {
          try {
            if (error) {
              console.error('❌ Data notification error:', error);
              
              // Check if error is due to disconnection
              const errorMessage = error?.message || String(error);
              if (
                errorMessage.includes('disconnected') ||
                errorMessage.includes('not connected') ||
                errorMessage.includes('Device is disconnected')
              ) {
                console.warn('⚠️ Disconnection detected in notification callback');
                this.handleDisconnection(errorMessage);
              }
              return;
            }

            // Check if device is still connected before processing data
            if (!this.connectedDevice) {
              console.warn('⚠️ Received data but device is null - ignoring');
              return;
            }

            if (characteristic?.value) {
              // 🎯 LOG RAW DATA FROM DEVICE (before any processing)
              console.log('📥 RAW DATA RECEIVED FROM DEVICE:');
              console.log('  - Base64 value:', characteristic.value);
              console.log('  - Base64 length:', characteristic.value.length);
              console.log('  - Timestamp:', new Date().toISOString());
              
              // Process data - will determine if it's Naadi or PPG
              // Use arrow function to preserve 'this' context
              this.handleUnifiedData(characteristic.value);
            } else {
              console.warn('⚠️ Received notification but characteristic.value is null/undefined');
            }
          } catch (callbackError) {
            console.error('❌ Error in notification callback:', callbackError);
            // Don't crash the app - just log the error
            // If it's a disconnection error, handle it
            const errorMessage = callbackError instanceof Error ? callbackError.message : String(callbackError);
            if (errorMessage.includes('disconnected') || errorMessage.includes('not connected')) {
              this.handleDisconnection(errorMessage);
            }
          }
        },
      );

      console.log('✅ PPG data notifications enabled');
    } catch (error) {
      console.error('❌ Setup data notifications error:', error);
      console.error('Error details:', JSON.stringify(error, Object.getOwnPropertyNames(error)));
      
      // Check if error is due to disconnection
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('disconnected') || errorMessage.includes('not connected')) {
        await this.handleDisconnection(errorMessage);
      }
      
      // Don't throw - allow connection to continue even if notifications fail
      // The app can still send commands, just won't receive data
    }
  }

  // 🎯 NEW: Unified data handler that processes PPG data only
  // Device sends: red0,ir0,red1,ir1,red2,ir2
  // VAT position: red0, ir0
  // PIT position: red1, ir1
  // KAF position: red2, ir2
  private handleUnifiedData(base64Data: string): void {
    try {
      // 🎯 LOG DECODED DATA (before processing)
      console.log('📥 DECODED DATA (before processing):');
      console.log('  - Base64 input:', base64Data);
      
      if (!base64Data || typeof base64Data !== 'string') {
        console.warn('⚠️ Invalid base64Data received:', typeof base64Data);
        return;
      }

      const decoded = atob(base64Data);
      console.log('  - Decoded string:', decoded);
      console.log('  - Decoded length:', decoded.length);
      console.log('  - Decoded type:', typeof decoded);
      
      // Log first 100 characters if string is long
      if (decoded.length > 100) {
        console.log('  - First 100 chars:', decoded.substring(0, 100));
      }

      if (!this.isCapturing) {
        console.log('⏸️ Data received but not capturing - ignoring');
        return; // Only process when capturing
      }

      // Process as PPG data (format: red0,ir0,red1,ir1,red2,ir2)
      console.log('✅ Processing as PPG data');
      this.handlePpgData(decoded);
    } catch (error) {
      // Log errors in data processing to help debug
      console.error('❌ Error in handleUnifiedData:', error);
    }
  }

  // Note: Naadi data processing removed - only PPG readings are captured now

  // 🎯 CORE: PPG Data Processing (high-frequency with batching)
  // Device sends: red0,ir0,red1,ir1,red2,ir2
  // VAT position: red0, ir0
  // PIT position: red1, ir1
  // KAF position: red2, ir2
  private handlePpgData(decoded: string): void {
    if (!this.isCapturing) {
      return; // Only process when capturing
    }

    try {
      // Parse the comma-separated values: red0,ir0,red1,ir1,red2,ir2
      const values = decoded.split(',').map(v => parseFloat(v.trim()));
      
      if (values.length !== 6 || values.some(v => isNaN(v) || !isFinite(v))) {
        console.warn('⚠️ Invalid PPG data format. Expected 6 values (red0,ir0,red1,ir1,red2,ir2), got:', decoded);
        return;
      }

      const [red0, ir0, red1, ir1, red2, ir2] = values;

      // Map values to positions based on current position
      // Only save the reading for the current position
      let red: number;
      let ir: number;

      switch (this.currentPosition) {
        case 'vat':
          red = red0;
          ir = ir0;
          break;
        case 'pit':
          red = red1;
          ir = ir1;
          break;
        case 'kaf':
          red = red2;
          ir = ir2;
          break;
        default:
          console.warn('⚠️ Unknown position:', this.currentPosition);
          return;
      }

      const ppgReading: PpgReading = {
        position: this.currentPosition,
        red: red,
        ir: ir,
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
      
      // 🎯 AUTO-STOP: Stop capture when PPG target is reached
      if (this.ppgReadingCounts[this.currentPosition] >= this.PPG_TARGET_PER_POSITION) {
        this.stopCaptureInternal();
        store.dispatch(stopCapture());
      }
    } catch (error) {
      console.error('❌ Error processing PPG data:', error);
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

  // 🎯 GENERIC: Send any data type to device (string, number, character, Uint8Array, etc.)
  async sendData(
    data: string | number | Uint8Array | ArrayBuffer,
    useResponse: boolean = true,
  ): Promise<void> {
    // 🎯 CHECK: Verify device is still connected before sending
    if (!this.connectedDevice) {
      console.error('❌ Cannot send data: No device connected');
      await this.handleDisconnection('Device not connected');
      throw new Error('Not connected to device');
    }

    // Check if device is actually connected
    try {
      const isConnected = await this.connectedDevice.isConnected();
      if (!isConnected) {
        console.warn('⚠️ Device connection lost - handling disconnection');
        await this.handleDisconnection('Device connection lost');
        throw new Error('Device disconnected');
      }
    } catch (checkError) {
      console.error('❌ Error checking connection status:', checkError);
      await this.handleDisconnection('Connection check failed');
      throw new Error('Device connection check failed');
    }

    // 🎯 SAFEGUARD: Re-fetch characteristic if null but device is still connected
    if (!this.dataCharacteristic) {
      if (this.connectedDevice) {
        console.warn('⚠️ dataCharacteristic is null but device is connected - attempting to re-fetch...');
        try {
          await this.setupCharacteristics(this.connectedDevice);
          if (!this.dataCharacteristic) {
            console.error('❌ Failed to re-fetch characteristic');
            await this.handleDisconnection('Characteristic not found');
            throw new Error('Characteristic not found - device may not be properly connected');
          }
          console.log('✅ Successfully re-fetched characteristic');
        } catch (refetchError) {
          console.error('❌ Error re-fetching characteristic:', refetchError);
          await this.handleDisconnection('Failed to re-fetch characteristic');
          throw new Error(`Not connected to device: ${refetchError instanceof Error ? refetchError.message : String(refetchError)}`);
        }
      } else {
        console.error('❌ Cannot send data: dataCharacteristic is null and device is not connected');
        await this.handleDisconnection('Device not connected');
        throw new Error('Not connected to device');
      }
    }

    try {
      console.log("userResponse", useResponse);
      console.log("data", data);
      
      
      console.log('📤 Preparing to send data:', { data, type: typeof data, useResponse });
      console.log('📤 Using characteristic:', this.dataCharacteristic?.uuid);
      
      // Convert data to base64 string
      const base64Data = convertToBase64(data);
      console.log('📤 Converted to base64, length:', base64Data.length);

      // Use the same characteristic for writing (it has WRITE property)
      if (useResponse) {
        console.log('📤 Writing with response...');
        console.log("base64Data", base64Data);
        
        await this.dataCharacteristic.writeWithResponse(base64Data);
        console.log('✅ Write with response successful');
      } else {
        console.log('📤 Writing without response...');
        await this.dataCharacteristic.writeWithoutResponse(base64Data);
        console.log('✅ Write without response successful');
      }
    } catch (error) {
      console.error('❌ Failed to send data:', error);
      console.error('Error details:', error instanceof Error ? error.message : String(error));
      console.error('Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      console.error('Current connection state:', {
        hasDevice: !!this.connectedDevice,
        hasCharacteristic: !!this.dataCharacteristic,
        deviceId: this.connectedDevice?.id,
      });

      // Check if error is due to disconnection
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (
        errorMessage.includes('disconnected') ||
        errorMessage.includes('not connected') ||
        errorMessage.includes('Device is disconnected') ||
        errorMessage.includes('Connection lost')
      ) {
        console.warn('⚠️ Disconnection detected during send - handling gracefully');
        await this.handleDisconnection(errorMessage);
      }

      throw new Error(`Failed to send data: ${errorMessage}`);
    }
  }


  // 🎯 CORE: Command handling for 3-sensor interference device
  // Sends character commands: 'a' (VAT), 'b' (PIT), 'c' (KAF), 'd' (ALL_THREE), 'e' (OFF - blocked)
  // Also supports: 'w' (NEXT), 'p' (PREVIOUS), 'r' (RESET)
  async sendCommand(command: BluetoothCommand): Promise<void> {
    // Check if device is connected before sending command
    if (!this.connectedDevice) {
      console.error('❌ Cannot send command: No device connected');
      await this.handleDisconnection('Device not connected');
      throw new Error('Not connected to device');
    }

    try {
      // 🎯 LOG CONNECTED DEVICE STATE BEFORE SENDING COMMAND
      console.log('📱 CONNECTED DEVICE STATE:');
      console.log('  - Has connected device:', !!this.connectedDevice);
      if (this.connectedDevice) {
        console.log('  - Device ID:', this.connectedDevice.id);
        console.log('  - Device Name:', this.connectedDevice.name);
        console.log('  - Device RSSI:', this.connectedDevice.rssi);
        console.log('  - Device IsConnected:', this.connectedDevice.isConnected);
      } else {
        console.log('  - ⚠️ No device connected!');
      }
      console.log('  - Has data characteristic:', !!this.dataCharacteristic);
      if (this.dataCharacteristic) {
        console.log('  - Characteristic UUID:', this.dataCharacteristic.uuid);
      } else {
        console.log('  - ⚠️ No characteristic available!');
      }
      
      console.log('📤 sendCommand called with:', command, typeof command);
      
      // Prevent sending OFF command (device shutdown)
      if (command === BluetoothCommand.OFF) {
        console.warn('⚠️ OFF command blocked - not allowed to switch off device');
        throw new Error('OFF command is not allowed');
      }

      // Validate command is a valid character
      const validCommands = [
        BluetoothCommand.VAT,
        BluetoothCommand.PIT,
        BluetoothCommand.KAF,
        BluetoothCommand.ALL_THREE,
        BluetoothCommand.NEXT,
        BluetoothCommand.PREVIOUS,
        BluetoothCommand.RESET,
      ];
      if (!validCommands.includes(command)) {
        throw new Error(`Invalid command: ${command}`);
      }

      // Send the character command directly as string
      // Device expects character: 'a', 'b', 'c', 'd', 'w', 'p', 'r'
      const commandString = String(command);
      console.log('📤 Sending command as character string:', commandString);
      console.log('📤 Command type:', typeof commandString);

      // Send the character string directly (will be base64 encoded)
      await this.sendData(commandString, true);
      console.log('✅ Command sent successfully as character:', commandString);

      // Handle command effects
      this.handleCommandSent(command);
    } catch (error) {
      console.error('❌ Error in sendCommand:', error);
      console.error('Command that failed:', command);

      // Check if error is due to disconnection
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (
        errorMessage.includes('disconnected') ||
        errorMessage.includes('not connected') ||
        errorMessage.includes('Device is disconnected') ||
        errorMessage.includes('Connection lost')
      ) {
        console.warn('⚠️ Disconnection detected during command send - handling gracefully');
        await this.handleDisconnection(errorMessage);
      }

      throw error;
    }
  }

  private handleCommandSent(command: BluetoothCommand): void {
    switch (command) {
      case BluetoothCommand.VAT:
        // VAT sensor activated - start capture if not already capturing
        if (!this.isCapturing) {
          this.startCaptureInternal();
        }
        break;
      case BluetoothCommand.PIT:
        // PIT sensor activated - start capture if not already capturing
        if (!this.isCapturing) {
          this.startCaptureInternal();
        }
        break;
      case BluetoothCommand.KAF:
        // KAF sensor activated - start capture if not already capturing
        if (!this.isCapturing) {
          this.startCaptureInternal();
        }
        break;
      case BluetoothCommand.ALL_THREE:
        // All three sensors activated - start capture if not already capturing
        if (!this.isCapturing) {
          this.startCaptureInternal();
        }
        break;
      case BluetoothCommand.NEXT:
        // Next position - handled by UI, no internal state change needed
        console.log('📍 NEXT command sent - position change handled by UI');
        break;
      case BluetoothCommand.PREVIOUS:
        // Previous position - handled by UI, no internal state change needed
        console.log('📍 PREVIOUS command sent - position change handled by UI');
        break;
      case BluetoothCommand.RESET:
        // Reset command - reset internal state
        this.resetStateInternal();
        console.log('🔄 RESET command sent - internal state reset');
        break;
      case BluetoothCommand.OFF:
        // OFF command should never reach here (blocked in sendCommand)
        console.warn('⚠️ OFF command handler called - this should not happen');
        break;
    }
  }

  // 🎯 CORE: Capture Control - sends sensor command based on current position
  public async startCapture(): Promise<void> {
    // Check if PPG target already reached for current position
    if (this.ppgReadingCounts[this.currentPosition] >= this.PPG_TARGET_PER_POSITION) {
      throw new Error(
        `${this.currentPosition.toUpperCase()} already has ${
          this.PPG_TARGET_PER_POSITION
        } PPG readings. Reset position to retake.`,
      );
    }

    // Send the appropriate sensor command based on current position
    let command: BluetoothCommand;
    switch (this.currentPosition) {
      case 'vat':
        command = BluetoothCommand.VAT; // Sends "a" (base64: YQ==)
        break;
      case 'pit':
        command = BluetoothCommand.PIT; // Sends "b" (base64: Yg==)
        break;
      case 'kaf':
        command = BluetoothCommand.KAF; // Sends "c" (base64: Yw==)
        break;
      default:
        throw new Error(`Unknown position: ${this.currentPosition}`);
    }

    await this.sendCommand(command);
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
    return this.ppgReadingCounts[this.currentPosition];
  }

  // 🎯 NEW: Sync position with Redux store
  public syncPositionWithStore(position: Position): void {
    this.currentPosition = position;
    console.log(
      `🔄 BluetoothService synced to position: ${position.toUpperCase()}`,
    );
  }

  // 🎯 CORE: Reset Operations - resets to VAT position
  public async resetDevice(): Promise<void> {
    // Stop capture first
    this.stopCaptureInternal();
    
    // Send RESET command to device
    await this.sendCommand(BluetoothCommand.RESET);
    
    // Reset internal state (handleCommandSent will also call this, but safe to call twice)
    this.resetStateInternal();
  }

  private resetStateInternal(): void {
    this.isCapturing = false;
    this.currentPosition = 'vat';
    this.ppgReadingCounts = { vat: 0, pit: 0, kaf: 0 }; // Reset PPG counts
    this.flushPpgBatch(); // Flush any remaining PPG data
    this.stopPpgBatchTimer(); // Stop PPG batching timer
  }

  public resetPositionReadingCount(position: Position): void {
    this.ppgReadingCounts[position] = 0; // Reset PPG count for position
  }

  public resetAllReadingCounts(): void {
    this.ppgReadingCounts = { vat: 0, pit: 0, kaf: 0 } as Record<Position, number>; // Reset PPG counts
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

  // Disconnect and cleanup (manual disconnect)
  async disconnect(): Promise<void> {
    console.log('🔌 Manual disconnect requested');
    await this.handleDisconnection('User disconnected');
  }

  destroy(): void {
    this.disconnect();
    this.bleManager.destroy();
  }
}
