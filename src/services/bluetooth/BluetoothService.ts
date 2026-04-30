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
  private isAllThreeMode: boolean = false; // When true, captures all 3 positions simultaneously
  // Note: Naadi readings removed - only PPG readings are captured now
  
  // 🎯 PPG BATCHING: Performance optimization for high-frequency data
  private ppgBatch: PpgReading[] = [];
  private readonly PPG_BATCH_SIZE = 1000; // Batch 1000 PPG readings at a time for better performance
  private readonly PPG_TARGET_PER_POSITION = 5000; // 5k PPG readings per position
  private ppgBatchTimer: any = null;
  private ppgReadingCounts = { vat: 0, pit: 0, kaf: 0 }; // Track PPG readings per position
  
  // 🎯 POLLING: Device requires continuous command sending to get data
  private pollingTimer: any = null;
  private readonly POLLING_INTERVAL = 100; // Send command every 100ms (~10 Hz) for PPG readings
  private isPolling: boolean = false; // Flag to prevent overlapping polling operations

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

  // 🎯 CHECK FOR STALE CONNECTIONS: Test if any device is still connected before scanning
  private async checkAndCleanupStaleConnection(): Promise<boolean> {
    // Check if we have a device reference
    if (!this.connectedDevice) {
      console.log('✅ No device reference - no stale connection to clean');
      return false; // No stale connection
    }

    console.log('🔍 Checking for stale connection...');
    const deviceToTest = this.connectedDevice;
    const deviceId = deviceToTest.id;

    try {
      // Check if device is actually connected
      const isConnected = await deviceToTest.isConnected();
      
      if (!isConnected) {
        console.log('✅ Device is not connected - clearing stale reference');
        // Device is not connected, just clear the reference
        this.connectedDevice = null;
        this.dataCharacteristic = null;
        this.dataSubscription = null;
        this.disconnectionSubscription = null;
        return false; // No active connection
      }

      console.log('⚠️ Device appears to be connected - testing with command...');
      
      // Device appears connected - test it by sending 'a' command
      // First, ensure we have the characteristic
      if (!this.dataCharacteristic) {
        try {
          await this.setupCharacteristics(deviceToTest);
        } catch (setupError) {
          console.warn('⚠️ Could not setup characteristics for stale device:', setupError);
          // If we can't setup characteristics, disconnect
          await this.handleDisconnection('Cannot setup characteristics for stale connection');
          return true; // Had a stale connection
        }
      }

      if (!this.dataCharacteristic) {
        console.warn('⚠️ No characteristic available - disconnecting stale device');
        await this.handleDisconnection('No characteristic available');
        return true; // Had a stale connection
      }

      // Try to send 'a' command and read response
      try {
        const commandString = 'a';
        const base64Data = convertToBase64(commandString);
        
        // Try to write directly to characteristic (bypass sendData to avoid disconnection handling)
        try {
          await this.dataCharacteristic.writeWithoutResponse(base64Data);
          console.log('✅ Test command sent successfully');
        } catch (writeError) {
          // If write fails, device is probably not really connected
          console.log('✅ Write test failed - device not really connected');
          await this.handleDisconnection('Write test failed - cleaning up');
          return true; // Had a stale connection
        }
        
        // Wait a bit for response
        await new Promise<void>(resolve => setTimeout(() => resolve(), 50));
        
        // Try to read
        if (this.dataCharacteristic && this.dataCharacteristic.isReadable) {
          try {
            const readValue = await this.dataCharacteristic.read();
            
            if (readValue && readValue.value) {
              console.log('⚠️ Device is still connected and responding - disconnecting...');
              // Device is connected and responding - disconnect it
              await this.handleDisconnection('Stale connection detected - cleaning up');
              return true; // Had a stale connection
            } else {
              // Device might be connected but not responding
              console.log('⚠️ Device might be connected but not responding - disconnecting...');
              await this.handleDisconnection('Device not responding - cleaning up');
              return true; // Had a stale connection
            }
          } catch (readError) {
            // If read fails, device is probably not really connected
            console.log('✅ Read test failed - device not really connected');
            await this.handleDisconnection('Read test failed - cleaning up');
            return true; // Had a stale connection
          }
        } else {
          // Characteristic not readable - disconnect
          console.log('⚠️ Characteristic not readable - disconnecting...');
          await this.handleDisconnection('Characteristic not readable - cleaning up');
          return true; // Had a stale connection
        }
      } catch (testError) {
        // If test fails, device is probably not really connected
        console.log('✅ Device test failed - not really connected, cleaning up');
        await this.handleDisconnection('Connection test failed');
        return true; // Had a stale connection
      }

    } catch (error) {
      console.warn('⚠️ Error checking stale connection:', error);
      // If check fails, assume device is not connected and clean up
      await this.handleDisconnection('Error checking connection - cleaning up');
      return true; // Had a stale connection (or error checking it)
    }
  }

  // Device scanning
  async startScanning(
    onDeviceFound: (device: BleDevice) => void,
    onError: (error: string) => void,
  ): Promise<void> {
    try {
      // 🎯 CHECK FOR STALE CONNECTIONS FIRST
      console.log('🔍 Checking for stale connections before scanning...');
      const hadStaleConnection = await this.checkAndCleanupStaleConnection();
      
      if (hadStaleConnection) {
        console.log('✅ Stale connection cleaned up - waiting 1 second before scanning...');
        // Wait a bit for cleanup to complete
        await new Promise<void>(resolve => setTimeout(() => resolve(), 1000));
      }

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
      try {
        this.disconnectionSubscription.remove();
      } catch (e) {
        console.warn('⚠️ Error removing existing disconnection subscription:', e);
      }
      this.disconnectionSubscription = null;
    }

    try {
      // Monitor device connection state
      this.disconnectionSubscription = device.onDisconnected((error, device) => {
        try {
          console.warn('⚠️ Device disconnected unexpectedly');
          if (error) {
            console.error('❌ Disconnection error:', error);
            console.error('❌ Disconnection error message:', error?.message);
            console.error('❌ Disconnection error type:', typeof error);
          }
          console.log('📱 Disconnected device:', device?.id);
          
          // Handle disconnection gracefully - don't await, just fire and forget
          // This prevents blocking the callback
          this.handleDisconnection(
            error?.message || 'Device disconnected unexpectedly',
          ).catch(disconnectError => {
            console.error('❌ Error in handleDisconnection from onDisconnected callback:', disconnectError);
            // Still update Redux state even if cleanup fails
            store.dispatch(disconnected());
          });
        } catch (callbackError) {
          console.error('❌ Error in onDisconnected callback:', callbackError);
          // Ensure Redux state is updated even if callback fails
          try {
            store.dispatch(disconnected());
          } catch (reduxError) {
            console.error('❌ Error updating Redux state:', reduxError);
          }
        }
      });

      console.log('✅ Disconnection listener setup complete');
    } catch (error) {
      console.error('❌ Failed to setup disconnection listener:', error);
      // Continue even if listener setup fails - we'll handle errors in operations
    }
  }

  // 🎯 NEW: Handle disconnection gracefully (called for both expected and unexpected disconnections)
  private isHandlingDisconnection: boolean = false; // Prevent multiple simultaneous disconnection handlers
  
  private async handleDisconnection(reason: string = 'Device disconnected'): Promise<void> {
    // 🎯 PREVENT MULTIPLE SIMULTANEOUS DISCONNECTION HANDLERS
    if (this.isHandlingDisconnection) {
      console.warn('⚠️ Disconnection already being handled, skipping duplicate call');
      return;
    }

    this.isHandlingDisconnection = true;

    try {
      console.log('🔄 Handling disconnection:', reason);

      // 🎯 STOP POLLING IMMEDIATELY - This prevents any new BLE operations
      try {
        this.stopPolling();
      } catch (e) {
        console.warn('⚠️ Error stopping polling during disconnection:', e);
      }

      // Stop capture if active
      if (this.isCapturing) {
        try {
          this.isCapturing = false; // Set flag first to prevent new operations
          this.flushPpgBatch(); // Flush any remaining PPG data
          this.stopPpgBatchTimer(); // Stop PPG batching timer
          store.dispatch(stopCapture());
        } catch (e) {
          console.warn('⚠️ Error stopping capture during disconnection:', e);
        }
      }

      // Clean up subscriptions - wrap each in try-catch to prevent one failure from blocking others
      if (this.dataSubscription) {
        try {
          this.dataSubscription.remove();
        } catch (e) {
          console.warn('⚠️ Error removing data subscription:', e);
        } finally {
          this.dataSubscription = null;
        }
      }

      if (this.disconnectionSubscription) {
        try {
          this.disconnectionSubscription.remove();
        } catch (e) {
          console.warn('⚠️ Error removing disconnection subscription:', e);
        } finally {
          this.disconnectionSubscription = null;
        }
      }

      // Clean up device connection - be very defensive here
      const deviceToCleanup = this.connectedDevice;
      const deviceId = deviceToCleanup?.id; // Store device ID for cache clearing
      
      if (deviceToCleanup) {
        try {
          // Always try to cancel connection, even if we're not sure it's connected
          // This ensures proper cleanup and cache clearing
          try {
            // Wrap cancelConnection in timeout - always try to cancel
            const cancelPromise = deviceToCleanup.cancelConnection();
            const cancelTimeout = new Promise<void>((resolve) => {
              setTimeout(() => resolve(), 3000); // 3 second timeout for cancel
            });
            
            await Promise.race([cancelPromise, cancelTimeout]);
            console.log('✅ Device connection cancelled successfully');
          } catch (cancelError) {
            // Even if cancel fails, the device might already be disconnected
            // This is okay - we just want to ensure cleanup happens
            console.warn('⚠️ Error canceling connection (device may already be disconnected):', cancelError);
          }
        } catch (e) {
          // Device might already be disconnected, ignore error
          console.warn('⚠️ Error during connection cleanup (device may already be disconnected):', e);
        } finally {
          // Always clear the device reference, even if cancel failed
          this.connectedDevice = null;
          console.log('✅ Device reference cleared');
        }
      }

      // Clear characteristics
      this.dataCharacteristic = null;

      // Reset internal state
      try {
        this.resetStateInternal();
      } catch (e) {
        console.warn('⚠️ Error resetting internal state:', e);
      }

      // 🎯 CLEAR CACHE: Clear discovered devices from Redux state
      // This ensures the device will appear in scan results next time
      try {
        store.dispatch(clearDiscoveredDevices());
      } catch (e) {
        console.warn('⚠️ Error clearing discovered devices:', e);
      }

      // Update Redux state
      try {
        store.dispatch(disconnected());
      } catch (e) {
        console.warn('⚠️ Error updating disconnected state:', e);
      }

      // 🎯 CLEAR BLE MANAGER CACHE: Invalidate device cache so it can be scanned again
      try {
        if (this.bleManager) {
          // Stop any ongoing scan
          try {
            const stopScanPromise = this.bleManager.stopDeviceScan();
            const stopScanTimeout = new Promise<void>((resolve) => {
              setTimeout(() => resolve(), 2000);
            });
            await Promise.race([stopScanPromise, stopScanTimeout]);
            console.log('✅ Scan stopped');
          } catch (stopScanError) {
            console.warn('⚠️ Error stopping scan:', stopScanError);
          }
          
          // Force clear device cache - the cancelConnection() call above should clear it
          // On Android, the BLE stack caches connected devices, so we ensure proper cancellation
          if (deviceId) {
            console.log('🔄 Device cache should be cleared after cancelConnection() for:', deviceId);
            // Note: react-native-ble-plx doesn't have a direct cache clear method
            // The cancelConnection() call above should handle cache clearing
            // If device still doesn't appear in scans, it might be a BLE stack issue
            // In that case, the user may need to toggle Bluetooth or restart the device
          }
          
          console.log('✅ BLE manager cache cleared');
        }
      } catch (cacheError) {
        console.warn('⚠️ Error clearing BLE cache:', cacheError);
        // Non-critical - continue with disconnection
      }

      console.log('✅ Disconnection handled successfully');
    } catch (error) {
      console.error('❌ ========== CRITICAL ERROR IN handleDisconnection ==========');
      console.error('❌ Error in handleDisconnection:', error);
      console.error('❌ Error type:', typeof error);
      console.error('❌ Error message:', error instanceof Error ? error.message : String(error));
      console.error('❌ Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      console.error('❌ ========== END CRITICAL ERROR ==========');
      
      // Still update Redux state even if cleanup fails
      try {
        store.dispatch(disconnected());
      } catch (reduxError) {
        console.error('❌ CRITICAL: Failed to update Redux state after disconnection error:', reduxError);
      }
    } finally {
      // Always reset the flag, even if there was an error
      this.isHandlingDisconnection = false;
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
      console.log('🔔 Creating monitor subscription for data characteristic...');
      console.log('🔔 Subscription will be active:', !!this.dataCharacteristic);
      console.log('🔔 Characteristic UUID:', this.dataCharacteristic.uuid);
      
      console.log('🔔 About to call monitor() on characteristic...');
      this.dataSubscription = this.dataCharacteristic.monitor(
        (error, characteristic) => {
          // 🎯 LOG IMMEDIATELY WHEN CALLBACK IS TRIGGERED
          console.log('🔔 ========== NOTIFICATION CALLBACK TRIGGERED ==========');
          console.log('🔔 Timestamp:', new Date().toISOString());
          console.log('🔔 Has error:', !!error);
          console.log('🔔 Has characteristic:', !!characteristic);
          console.log('🔔 Characteristic value exists:', !!characteristic?.value);
          
          try {
          if (error) {
            console.error('❌ Data notification error:', error);
              console.error('❌ Error type:', typeof error);
              console.error('❌ Error message:', error?.message);
              console.error('❌ Error stack:', error instanceof Error ? error.stack : 'No stack');
              
              // Check if error is due to disconnection
              const errorMessage = error?.message || String(error) || 'Unknown error';
              if (
                errorMessage.includes('disconnected') ||
                errorMessage.includes('not connected') ||
                errorMessage.includes('Device is disconnected') ||
                errorMessage.includes('Connection lost') ||
                errorMessage.includes('Device disconnected')
              ) {
                console.warn('⚠️ Disconnection detected in notification callback');
                // Don't await - fire and forget to prevent blocking
                this.handleDisconnection(errorMessage).catch(disconnectError => {
                  console.error('❌ Error in handleDisconnection from notification callback:', disconnectError);
                });
              }
              console.log('🔔 ===========================================');
            return;
          }

            // Check if device is still connected before processing data
            if (!this.connectedDevice) {
              console.warn('⚠️ Received data but device is null - ignoring');
              console.log('🔔 ===========================================');
              return;
            }

            // Check if we're handling disconnection - don't process data during disconnection
            if (this.isHandlingDisconnection) {
              console.warn('⚠️ Received data during disconnection handling - ignoring');
              console.log('🔔 ===========================================');
              return;
            }

            if (!characteristic) {
              console.warn('⚠️ Characteristic is null in notification callback');
              console.log('🔔 ===========================================');
              return;
            }

            if (characteristic?.value) {
              try {
                // 🎯 LOG RAW DATA FROM DEVICE (before any processing)
                console.log('📥 ========== RAW BLE DATA RECEIVED ==========');
                console.log('📥 Timestamp:', new Date().toISOString());
                console.log('📥 Base64 value (raw):', characteristic.value);
                console.log('📥 Base64 length:', characteristic.value.length);
                console.log('📥 Base64 type:', typeof characteristic.value);
                
                // Try to decode and show raw bytes
                try {
                  const decoded = atob(characteristic.value);
                  console.log('📥 Decoded string (raw):', decoded);
                  console.log('📥 Decoded length:', decoded.length);
                  
                  // Show hex representation of raw bytes
                  const hexBytes = Array.from(decoded)
                    .map(c => c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase())
                    .join('-');
                  console.log('📥 Raw bytes (hex):', hexBytes);
                  
                  // Show ASCII representation
                  const asciiBytes = Array.from(decoded)
                    .map(c => {
                      const code = c.charCodeAt(0);
                      return code >= 32 && code <= 126 ? c : `\\x${code.toString(16).padStart(2, '0')}`;
                    })
                    .join('');
                  console.log('📥 Raw bytes (ASCII):', asciiBytes);
                } catch (decodeError) {
                  console.warn('⚠️ Could not decode base64 for raw logging:', decodeError);
                }
                
                console.log('📥 ===========================================');
                
                // Process data - will determine if it's Naadi or PPG
                // Use arrow function to preserve 'this' context
                this.handleUnifiedData(characteristic.value);
              } catch (dataError) {
                console.error('❌ Error processing data in notification callback:', dataError);
                // Don't crash - just log and continue
              }
            } else {
              console.warn('⚠️ Received notification but characteristic.value is null/undefined');
              console.warn('⚠️ Characteristic object:', characteristic);
              console.warn('⚠️ Characteristic keys:', characteristic ? Object.keys(characteristic) : 'null');
            }
            console.log('🔔 ===========================================');
          } catch (callbackError) {
            console.error('❌ ========== CRITICAL ERROR IN NOTIFICATION CALLBACK ==========');
            console.error('❌ Error in notification callback:', callbackError);
            console.error('❌ Error type:', typeof callbackError);
            console.error('❌ Error message:', callbackError instanceof Error ? callbackError.message : String(callbackError));
            console.error('❌ Error stack:', callbackError instanceof Error ? callbackError.stack : 'No stack trace');
            console.error('❌ ========== END CRITICAL ERROR ==========');
            
            // Don't crash the app - just log the error
            // If it's a disconnection error, handle it
            const errorMessage = callbackError instanceof Error ? callbackError.message : String(callbackError);
            if (
              errorMessage.includes('disconnected') || 
              errorMessage.includes('not connected') ||
              errorMessage.includes('Device disconnected')
            ) {
              // Don't await - fire and forget to prevent blocking
              this.handleDisconnection(errorMessage).catch(disconnectError => {
                console.error('❌ Error in handleDisconnection from callback error:', disconnectError);
              });
            }
          }
        },
      );

      console.log('✅ monitor() call completed');
      console.log('📡 Data subscription created:', !!this.dataSubscription);
      console.log('📡 Subscription object:', this.dataSubscription);
      console.log('📡 Subscription type:', typeof this.dataSubscription);
      console.log('📡 Characteristic UUID:', this.dataCharacteristic.uuid);
      console.log('📡 Characteristic isNotifiable:', this.dataCharacteristic.isNotifiable);
      console.log('📡 Characteristic isIndicatable:', this.dataCharacteristic.isIndicatable);
      console.log('✅ PPG data notifications enabled');
      
      // Verify the subscription was created successfully
      if (this.dataSubscription) {
        console.log('✅ Subscription is active and ready to receive notifications');
        console.log('📡 Waiting for device to send data...');
        console.log('📡 The callback will be triggered when data arrives');
      } else {
        console.error('❌ CRITICAL: Subscription is NULL after monitor() call!');
        console.error('❌ This means notifications will NOT work!');
      }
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

      // 🎯 ALWAYS PROCESS AND LOG DATA (even when not capturing)
      // This allows us to see what data is coming from the device
      // Pass logOnly=true if not capturing, false if capturing (will save to state)
      this.handlePpgData(decoded, !this.isCapturing);
    } catch (error) {
      // Log errors in data processing to help debug
      console.error('❌ Error in handleUnifiedData:', error);
    }
  }

  // Note: Naadi data processing removed - only PPG readings are captured now

  // 🎯 CORE: PPG Data Processing (high-frequency with batching)
  // Device sends: red0,ir0,red1,ir1,red2,ir2 (with trailing comma and null bytes)
  // Format: "13322,38418,10821,45790,13160,49921," + null bytes (0x00)
  // VAT position: red0, ir0
  // PIT position: red1, ir1
  // KAF position: red2, ir2
  // @param decoded - The decoded string from device
  // @param logOnly - If true, only log the values without saving to state
  private handlePpgData(decoded: string, logOnly: boolean = false): void {
    try {
      // 🎯 CLEAN DATA: Remove null bytes (0x00) and trim whitespace
      // The device sends null bytes as padding at the end
      const cleaned = decoded.replace(/\0/g, '').trim();
      
      // 🎯 REMOVE TRAILING COMMA: Device sends trailing comma before null bytes
      // Example: "13322,38418,10821,45790,13160,49921," -> "13322,38418,10821,45790,13160,49921"
      const trimmed = cleaned.replace(/,$/, '').trim();
      
      // 🎯 SPLIT AND FILTER: Split by comma and filter out empty strings
      // This handles cases where there might be extra commas or empty values
      const parts = trimmed.split(',').filter(p => p.trim().length > 0);
      
      // 🎯 PARSE VALUES: Convert string numbers to floats
      const values = parts.map(v => {
        const trimmed = v.trim();
        const parsed = parseFloat(trimmed);
        return parsed;
      });
      
      // 🎯 VALIDATE: Must have exactly 6 numeric values
      if (values.length !== 6 || values.some(v => isNaN(v) || !isFinite(v))) {
        console.warn('⚠️ Invalid PPG data format. Expected 6 values (red0,ir0,red1,ir1,red2,ir2)');
        console.warn('⚠️ Received raw:', decoded);
        console.warn('⚠️ Cleaned:', cleaned);
        console.warn('⚠️ Trimmed:', trimmed);
        console.warn('⚠️ Parts:', parts);
        console.warn('⚠️ Values:', values);
        console.warn('⚠️ Values length:', values.length);
        return;
      }

      const [red0, ir0, red1, ir1, red2, ir2] = values;

      // 🎯 ALWAYS LOG THE VALUES (regardless of capture state)
      console.log('📊 ========== PPG DATA VALUES ==========');
      console.log('📊 VAT (red0, ir0):', red0, ir0);
      console.log('📊 PIT (red1, ir1):', red1, ir1);
      console.log('📊 KAF (red2, ir2):', red2, ir2);
      console.log('📊 Current Position:', this.currentPosition.toUpperCase());
      console.log('📊 Is Capturing:', this.isCapturing);
      
      // 🎯 ONLY SAVE TO STATE WHEN CAPTURING
      if (logOnly || !this.isCapturing) {
        // Just log, don't save
        console.log('📊 Status: LOGGED ONLY (not saving to state)');
        console.log('📊 ======================================');
        return;
      }

      console.log('📊 Status: SAVING TO STATE');
      console.log('📊 ======================================');

      // Create separate readings for each position from the 6 values
      const timestamp = Date.now();
      
      if (this.isAllThreeMode) {
        // In ALL_THREE mode, create 3 separate readings (one for each position)
        const vatReading: PpgReading = {
          position: 'vat',
          red: red0,
          ir: ir0,
          timestamp: timestamp,
        };
        
        const pitReading: PpgReading = {
          position: 'pit',
          red: red1,
          ir: ir1,
          timestamp: timestamp,
        };
        
        const kafReading: PpgReading = {
          position: 'kaf',
          red: red2,
          ir: ir2,
          timestamp: timestamp,
        };
        
        // Add all three readings to batch
        this.ppgBatch.push(vatReading, pitReading, kafReading);
        
        // Update counts for all positions
        this.ppgReadingCounts['vat']++;
        this.ppgReadingCounts['pit']++;
        this.ppgReadingCounts['kaf']++;
      } else {
        // Normal mode - create reading only for current position
        // Use the appropriate values based on current position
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
            console.warn('⚠️ Unknown position, using VAT values');
            red = red0;
            ir = ir0;
        }
        
        const ppgReading: PpgReading = {
          position: this.currentPosition,
          red: red,
          ir: ir,
          timestamp: timestamp,
        };
        
        // Add to batch
        this.ppgBatch.push(ppgReading);
        
        // Update count for current position
        this.ppgReadingCounts[this.currentPosition]++;
      }
        
        // Process batch when it reaches the batch size
        if (this.ppgBatch.length >= this.PPG_BATCH_SIZE) {
          this.flushPpgBatch();
        }
        
      // 🎯 AUTO-STOP: Stop capture when PPG target is reached
      if (this.isAllThreeMode) {
        // In ALL_THREE mode, stop when any position reaches target
        const positions: Position[] = ['vat', 'pit', 'kaf'];
        const reachedTarget = positions.some(
          pos => this.ppgReadingCounts[pos] >= this.PPG_TARGET_PER_POSITION
        );
        if (reachedTarget) {
          this.stopCaptureInternal();
          store.dispatch(stopCapture());
          console.log('🎯 Target reached in ALL_THREE mode - STOPPING CAPTURE');
        }
      } else {
        // Normal mode - stop when current position reaches target
        if (this.ppgReadingCounts[this.currentPosition] >= this.PPG_TARGET_PER_POSITION) {
          this.stopCaptureInternal();
          store.dispatch(stopCapture());
          console.log(
            `🎯 Target reached for ${this.currentPosition.toUpperCase()}: ${
              this.ppgReadingCounts[this.currentPosition]
            } readings - STOPPING CAPTURE`,
          );
        }
      }
    } catch (error) {
      console.error('❌ Error processing PPG data:', error);
    }
  }

  // 🎯 PPG BATCHING: Flush accumulated PPG readings to Redux
  private flushPpgBatch(): void {
    if (this.ppgBatch.length === 0) return;

    // Dispatch all batched readings at once
    // Each reading already has the correct position, so just dispatch directly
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
    // 🎯 DEVICE-LEVEL CHECK: Verify device is still connected before sending
    if (!this.connectedDevice) {
      console.error('❌ Cannot send data: No device connected');
      // Don't call handleDisconnection here - it might cause issues if already disconnected
      throw new Error('Not connected to device');
    }

    // Check if device is actually connected - wrap in timeout to prevent hanging
    try {
      const connectionCheckPromise = this.connectedDevice.isConnected();
      const timeoutPromise = new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(false), 2000); // 2 second timeout
      });
      
      const isConnected = await Promise.race([connectionCheckPromise, timeoutPromise]);
      
      if (!isConnected) {
        console.warn('⚠️ Device connection lost - handling disconnection');
        // Fire and forget - don't await to prevent blocking
        this.handleDisconnection('Device connection lost').catch(() => {});
        throw new Error('Device disconnected');
      }
    } catch (checkError) {
      console.error('❌ Error checking connection status:', checkError);
      const errorMessage = checkError instanceof Error ? checkError.message : String(checkError);
      
      // If it's a disconnection error, handle it (fire and forget)
      if (
        errorMessage.includes('disconnected') ||
        errorMessage.includes('not connected') ||
        errorMessage.includes('Device disconnected')
      ) {
        // Fire and forget - don't await to prevent blocking
        this.handleDisconnection('Connection check failed').catch(() => {});
      }
      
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
      
      // Convert data to base64 string with error handling
      let base64Data: string;
      try {
        base64Data = convertToBase64(data);
        console.log('📤 Converted to base64, length:', base64Data.length);
        console.log("base64Data", base64Data);
      } catch (base64Error) {
        console.error('❌ Failed to convert data to base64:', base64Error);
        const base64ErrorMessage = base64Error instanceof Error ? base64Error.message : String(base64Error);
        throw new Error(`Base64 conversion failed: ${base64ErrorMessage}`);
      }

      // Validate characteristic before writing
      if (!this.dataCharacteristic) {
        throw new Error('Characteristic is null - cannot write data');
      }

      // Use the same characteristic for writing (it has WRITE property)
      try {
        // 🎯 ADD SMALL DELAY: Give BLE stack time to be ready
        // Sometimes immediate writes after connection can cause native crashes
        await new Promise<void>(resolve => setTimeout(() => resolve(), 50));
        
        if (useResponse) {
          console.log('📤 Writing with response...');
          console.log('📤 Base64 data being sent:', base64Data);
          console.log('📤 Characteristic UUID:', this.dataCharacteristic.uuid);
          console.log('📤 Characteristic properties:', {
            isWritableWithResponse: this.dataCharacteristic.isWritableWithResponse,
            isWritableWithoutResponse: this.dataCharacteristic.isWritableWithoutResponse,
          });
          
          // 🎯 DEFENSIVE: Double-check characteristic is still valid
          if (!this.dataCharacteristic) {
            throw new Error('Characteristic became null before write');
          }
          
          // 🎯 WRAP IN PROMISE WITH TIMEOUT: Prevent hanging if native code crashes
          const writePromise = this.dataCharacteristic.writeWithResponse(base64Data);
          const timeoutPromise = new Promise((_, reject) => {
            setTimeout(() => reject(new Error('Write operation timed out after 5 seconds')), 5000);
          });
          
          console.log('📤 Calling writeWithResponse...');
          await Promise.race([writePromise, timeoutPromise]);
          console.log('✅ Write with response successful');
          console.log('✅ Command/data sent successfully to device');
        } else {
          console.log('📤 Writing without response...');
          console.log('📤 Base64 data being sent:', base64Data);
          console.log('📤 Characteristic UUID:', this.dataCharacteristic.uuid);
          
          // 🎯 DEFENSIVE: Double-check characteristic is still valid
          if (!this.dataCharacteristic) {
            throw new Error('Characteristic became null before write');
          }
          
          // 🎯 WRAP IN PROMISE WITH TIMEOUT: Prevent hanging if native code crashes
          const writePromise = this.dataCharacteristic.writeWithoutResponse(base64Data);
          const timeoutPromise = new Promise((_, reject) => {
            setTimeout(() => reject(new Error('Write operation timed out after 5 seconds')), 5000);
          });
          
          console.log('📤 Calling writeWithoutResponse...');
          await Promise.race([writePromise, timeoutPromise]);
          console.log('✅ Write without response successful');
          console.log('✅ Command/data sent successfully to device');
        }
      } catch (writeError) {
        console.error('❌ ========== WRITE ERROR START ==========');
        console.error('❌ Failed to write to characteristic:', writeError);
        console.error('❌ Write error type:', typeof writeError);
        console.error('❌ Write error constructor:', writeError?.constructor?.name);
        console.error('❌ Write error message:', writeError instanceof Error ? writeError.message : String(writeError));
        console.error('❌ Write error stack:', writeError instanceof Error ? writeError.stack : 'No stack trace');
        console.error('❌ Base64 data that failed:', base64Data);
        console.error('❌ Characteristic state:', {
          uuid: this.dataCharacteristic?.uuid,
          isWritableWithResponse: this.dataCharacteristic?.isWritableWithResponse,
          isWritableWithoutResponse: this.dataCharacteristic?.isWritableWithoutResponse,
        });
        console.error('❌ Device state:', {
          isConnected: this.connectedDevice ? 'checking...' : 'null',
          deviceId: this.connectedDevice?.id,
        });
        
        // Check device connection status
        if (this.connectedDevice) {
          try {
            const isConnected = await this.connectedDevice.isConnected();
            console.error('❌ Device isConnected check:', isConnected);
          } catch (checkError) {
            console.error('❌ Error checking device connection:', checkError);
          }
        }
        
        const writeErrorMessage = writeError instanceof Error ? writeError.message : String(writeError);
        console.error('❌ ========== WRITE ERROR END ==========');
        
        // 🎯 FALLBACK: If writeWithResponse fails, try writeWithoutResponse
        // Sometimes the device doesn't respond properly to writeWithResponse
        if (useResponse && this.dataCharacteristic?.isWritableWithoutResponse) {
          console.warn('⚠️ writeWithResponse failed, attempting fallback to writeWithoutResponse...');
          try {
            // Small delay before retry
            await new Promise<void>(resolve => setTimeout(() => resolve(), 100));
            
            if (!this.dataCharacteristic) {
              throw new Error('Characteristic is null - cannot retry write');
            }
            
            console.log('📤 Retrying with writeWithoutResponse...');
            const retryPromise = this.dataCharacteristic.writeWithoutResponse(base64Data);
            const timeoutPromise = new Promise((_, reject) => {
              setTimeout(() => reject(new Error('Retry write operation timed out')), 5000);
            });
            
            await Promise.race([retryPromise, timeoutPromise]);
            console.log('✅ Fallback writeWithoutResponse successful');
            return; // Success - exit early
          } catch (retryError) {
            console.error('❌ Fallback writeWithoutResponse also failed:', retryError);
            // Continue to error handling below
          }
        }
        
        // Check if error is due to disconnection or invalid characteristic
        if (
          writeErrorMessage.includes('disconnected') ||
          writeErrorMessage.includes('not connected') ||
          writeErrorMessage.includes('Device is disconnected') ||
          writeErrorMessage.includes('Connection lost') ||
          writeErrorMessage.includes('Characteristic not found') ||
          writeErrorMessage.includes('Invalid characteristic') ||
          writeErrorMessage.includes('timed out')
        ) {
          console.warn('⚠️ Disconnection or invalid characteristic detected during write - handling gracefully');
          try {
            await this.handleDisconnection(writeErrorMessage);
          } catch (disconnectError) {
            console.error('❌ Error in handleDisconnection during write error:', disconnectError);
          }
        }
        
        throw new Error(`Write operation failed: ${writeErrorMessage}`);
      }
    } catch (error) {
      console.error('❌ ========== SEND DATA ERROR START ==========');
      console.error('❌ Failed to send data:', error);
      console.error('❌ Error type:', typeof error);
      console.error('❌ Error constructor:', error?.constructor?.name);
      console.error('❌ Error details:', error instanceof Error ? error.message : String(error));
      console.error('❌ Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      console.error('❌ Data that failed to send:', data);
      console.error('❌ Data type:', typeof data);
      console.error('❌ Use response:', useResponse);
      console.error('❌ Current connection state:', {
        hasDevice: !!this.connectedDevice,
        hasCharacteristic: !!this.dataCharacteristic,
        deviceId: this.connectedDevice?.id,
        deviceName: this.connectedDevice?.name,
        characteristicUuid: this.dataCharacteristic?.uuid,
      });
      
      // Try to get more device info
      if (this.connectedDevice) {
        try {
          const isConnected = await this.connectedDevice.isConnected();
          console.error('❌ Device isConnected:', isConnected);
        } catch (checkError) {
          console.error('❌ Error checking device connection:', checkError);
        }
      }
      
      console.error('❌ ========== SEND DATA ERROR END ==========');

      // Check if error is due to disconnection
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (
        errorMessage.includes('disconnected') ||
        errorMessage.includes('not connected') ||
        errorMessage.includes('Device is disconnected') ||
        errorMessage.includes('Connection lost')
      ) {
        console.warn('⚠️ Disconnection detected during send - handling gracefully');
        try {
          await this.handleDisconnection(errorMessage);
        } catch (disconnectError) {
          console.error('❌ Error in handleDisconnection:', disconnectError);
          console.error('❌ Disconnect error type:', typeof disconnectError);
          console.error('❌ Disconnect error message:', disconnectError instanceof Error ? disconnectError.message : String(disconnectError));
          // Don't throw - we've already logged the error
        }
      }

      // Re-throw the error so caller can handle it
      throw error;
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
      try {
        console.log('📤 ========== SENDING COMMAND START ==========');
        console.log('📤 Command:', command);
        console.log('📤 Command string:', commandString);
        console.log('📤 Command type:', typeof commandString);
        
        // 🎯 USE writeWithoutResponse: Device may not respond to writeWithResponse properly
        // This prevents native crashes that can occur with writeWithResponse
        // nRF Connect uses write without response for similar devices
        await this.sendData(commandString, false);
        console.log('✅ Command sent successfully as character:', commandString);
        console.log('✅ ========== COMMAND SENT SUCCESSFULLY ==========');

        // 🎯 CHECK FOR INCOMING DATA AFTER SENDING COMMAND
        console.log('📥 ========== CHECKING FOR INCOMING DATA ==========');
        console.log('📥 Subscription status:', !!this.dataSubscription);
        console.log('📥 Characteristic status:', !!this.dataCharacteristic);
        
        // Try to read the characteristic value immediately after sending command
        if (this.dataCharacteristic && this.dataCharacteristic.isReadable) {
          try {
            console.log('📥 Attempting to read characteristic value...');
            const readValue = await this.dataCharacteristic.read();
            console.log('📥 READ VALUE RECEIVED:', readValue.value);
            console.log('📥 Read value base64:', readValue.value);
            if (readValue.value) {
              try {
                const decoded = atob(readValue.value);
                console.log('📥 Read value decoded:', decoded);
                console.log('📥 Read value hex:', Array.from(decoded)
                  .map(c => c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase())
                  .join('-'));
              } catch (e) {
                console.warn('⚠️ Could not decode read value:', e);
              }
            }
          } catch (readError) {
            console.warn('⚠️ Could not read characteristic:', readError);
          }
        } else {
          console.log('📥 Characteristic is not readable, will rely on notifications');
        }
        
        // Wait a bit and check if notifications are working
        console.log('📥 Waiting 2 seconds to see if notifications arrive...');
        setTimeout(() => {
          console.log('📥 2 seconds passed - checking if any data was received via notifications');
          console.log('📥 Subscription still active:', !!this.dataSubscription);
          console.log('📥 If you see this but no notification logs above, notifications may not be working');
        }, 2000);
        
        console.log('📥 ===========================================');

        // Handle command effects only if send was successful
        try {
          console.log('📤 Handling command effects for:', command);
      this.handleCommandSent(command);
          console.log('✅ Command effects handled successfully');
        } catch (commandEffectError) {
          console.error('❌ ========== COMMAND EFFECT ERROR START ==========');
          console.error('❌ Error in handleCommandSent:', commandEffectError);
          console.error('❌ Command that caused effect error:', command);
          console.error('❌ Error type:', typeof commandEffectError);
          console.error('❌ Error message:', commandEffectError instanceof Error ? commandEffectError.message : String(commandEffectError));
          console.error('❌ Error stack:', commandEffectError instanceof Error ? commandEffectError.stack : 'No stack trace');
          console.error('❌ ========== COMMAND EFFECT ERROR END ==========');
          // Don't throw - command was sent successfully, just effect handling failed
        }
      } catch (sendError) {
        console.error('❌ ========== SEND DATA ERROR START ==========');
        console.error('❌ Error in sendData:', sendError);
        console.error('❌ Command that failed:', command);
        console.error('❌ Command string:', commandString);
        console.error('❌ Error type:', typeof sendError);
        console.error('❌ Error constructor:', sendError?.constructor?.name);
        console.error('❌ Error message:', sendError instanceof Error ? sendError.message : String(sendError));
        console.error('❌ Error stack:', sendError instanceof Error ? sendError.stack : 'No stack trace');
        console.error('❌ ========== SEND DATA ERROR END ==========');
        // sendData already handles disconnection, just re-throw
        throw sendError;
      }
    } catch (error) {
      console.error('❌ ========== SEND COMMAND ERROR START ==========');
      console.error('❌ Error in sendCommand:', error);
      console.error('❌ Command that failed:', command);
      console.error('❌ Error type:', typeof error);
      console.error('❌ Error constructor:', error?.constructor?.name);
      console.error('❌ Error message:', error instanceof Error ? error.message : String(error));
      console.error('❌ Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      console.error('❌ Current state:', {
        hasDevice: !!this.connectedDevice,
        hasCharacteristic: !!this.dataCharacteristic,
        deviceId: this.connectedDevice?.id,
        characteristicUuid: this.dataCharacteristic?.uuid,
        isCapturing: this.isCapturing,
        currentPosition: this.currentPosition,
      });
      console.error('❌ ========== SEND COMMAND ERROR END ==========');

      // Check if error is due to disconnection
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (
        errorMessage.includes('disconnected') ||
        errorMessage.includes('not connected') ||
        errorMessage.includes('Device is disconnected') ||
        errorMessage.includes('Connection lost')
      ) {
        console.warn('⚠️ Disconnection detected during command send - handling gracefully');
        try {
          await this.handleDisconnection(errorMessage);
        } catch (disconnectError) {
          console.error('❌ Error in handleDisconnection:', disconnectError);
          console.error('❌ Disconnect error type:', typeof disconnectError);
          console.error('❌ Disconnect error message:', disconnectError instanceof Error ? disconnectError.message : String(disconnectError));
          console.error('❌ Disconnect error stack:', disconnectError instanceof Error ? disconnectError.stack : 'No stack trace');
          // Don't throw - we've already logged the error
        }
      }

      // Re-throw the error so caller can handle it
      throw error;
    }
  }

  private handleCommandSent(command: BluetoothCommand): void {
    switch (command) {
      case BluetoothCommand.VAT:
        // VAT sensor activated - disable ALL_THREE mode and update position
        // DO NOT start capture automatically - only when Start Capture button is pressed
        this.isAllThreeMode = false;
        this.currentPosition = 'vat';
        console.log('🔄 VAT position activated - capture will start only when Start Capture is pressed');
        break;
      case BluetoothCommand.PIT:
        // PIT sensor activated - disable ALL_THREE mode and update position
        // DO NOT start capture automatically - only when Start Capture button is pressed
        this.isAllThreeMode = false;
        this.currentPosition = 'pit';
        console.log('🔄 PIT position activated - capture will start only when Start Capture is pressed');
        break;
      case BluetoothCommand.KAF:
        // KAF sensor activated - disable ALL_THREE mode and update position
        // DO NOT start capture automatically - only when Start Capture button is pressed
        this.isAllThreeMode = false;
        this.currentPosition = 'kaf';
        console.log('🔄 KAF position activated - capture will start only when Start Capture is pressed');
        break;
      case BluetoothCommand.ALL_THREE:
        // All three sensors activated - enable ALL_THREE mode
        // DO NOT start capture automatically - only when Start Capture button is pressed
        this.isAllThreeMode = true;
        console.log('🔄 ALL_THREE mode enabled - capture will start only when Start Capture is pressed');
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
    console.log('🎬 ========== STARTING CAPTURE ==========');
    console.log('📍 Current position:', this.currentPosition);
    console.log('🔔 Data subscription active:', !!this.dataSubscription);
    console.log('🔔 Data characteristic exists:', !!this.dataCharacteristic);
    console.log('🔔 Connected device exists:', !!this.connectedDevice);
    console.log('🔔 Is capturing:', this.isCapturing);
    
    // Verify subscription is still active
    if (!this.dataSubscription) {
      console.warn('⚠️ WARNING: Data subscription is null! Notifications may not work.');
    }
    
    if (!this.dataCharacteristic) {
      console.warn('⚠️ WARNING: Data characteristic is null! Cannot receive data.');
    }
    
    // Check if PPG target already reached
    if (this.isAllThreeMode) {
      // In ALL_THREE mode, check if any position has reached target
      const positions: Position[] = ['vat', 'pit', 'kaf'];
      const reachedTarget = positions.find(
        pos => this.ppgReadingCounts[pos] >= this.PPG_TARGET_PER_POSITION
      );
      if (reachedTarget) {
        throw new Error(
          `${reachedTarget.toUpperCase()} already has ${
            this.PPG_TARGET_PER_POSITION
          } PPG readings. Reset position to retake.`,
        );
      }
      // Send ALL_THREE command
      await this.sendCommand(BluetoothCommand.ALL_THREE);
    } else {
      // Normal mode - check current position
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
    
    // 🎯 START POLLING: After sending the command, start capture and polling
    this.startCaptureInternal();
  }

  private startCaptureInternal(): void {
    console.log('🎬 startCaptureInternal called');
    console.log('🔔 Subscription status before starting:', !!this.dataSubscription);
    console.log('🔔 Characteristic status before starting:', !!this.dataCharacteristic);
    
    this.isCapturing = true;
    this.startPpgBatchTimer(); // Start PPG batching timer
    this.startPolling(); // Start polling to continuously request data
    
    console.log('✅ Capture started internally, isCapturing:', this.isCapturing);
    console.log('✅ Polling started - will continuously send commands to get data');
  }

  public stopCaptureInternal(): void {
    this.isCapturing = false;
    this.stopPolling(); // Stop polling first to prevent any new operations
    this.flushPpgBatch(); // Flush any remaining PPG data
    this.stopPpgBatchTimer(); // Stop PPG batching timer
  }
  
  // 🎯 POLLING: Start continuous command sending to get data
  private startPolling(): void {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
    }
    
    // Reset polling flag
    this.isPolling = false;
    
    console.log('🔄 Starting polling - will send command every', this.POLLING_INTERVAL, 'ms');
    
    this.pollingTimer = setInterval(async () => {
      // Prevent overlapping operations
      if (this.isPolling) {
        // Silently skip - don't log warning as it's expected behavior
        return;
      }
      
      if (!this.isCapturing) {
        console.log('🔄 Polling stopped - capture is not active');
        this.stopPolling();
        return;
      }
      
      // 🎯 DEVICE-LEVEL CHECK: Verify device is actually connected before polling
      if (!this.connectedDevice) {
        console.warn('⚠️ Cannot poll - device not available');
        this.stopPolling();
        return;
      }
      
      // Check if device is actually connected (don't rely on characteristic)
      try {
        const isConnected = await this.connectedDevice.isConnected();
        if (!isConnected) {
          console.warn('⚠️ Device disconnected - stopping polling');
          this.stopPolling();
          // Handle disconnection
          this.handleDisconnection('Device disconnected during polling').catch(() => {
            // Ignore errors in disconnection handler
          });
          return;
        }
      } catch (connectionCheckError) {
        console.warn('⚠️ Error checking device connection - stopping polling:', connectionCheckError);
        this.stopPolling();
        // Handle disconnection
        this.handleDisconnection('Connection check failed during polling').catch(() => {
          // Ignore errors in disconnection handler
        });
        return;
      }
      
      // Only check characteristic after confirming device is connected
      if (!this.dataCharacteristic) {
        console.warn('⚠️ Cannot poll - characteristic not available');
        return;
      }
      
      this.isPolling = true;
      
      try {
        // Get the command - use ALL_THREE if in that mode, otherwise use current position
        let command: BluetoothCommand;
        if (this.isAllThreeMode) {
          command = BluetoothCommand.ALL_THREE; // 'd' - reads all three sensors
        } else {
          switch (this.currentPosition) {
            case 'vat':
              command = BluetoothCommand.VAT; // 'a'
              break;
            case 'pit':
              command = BluetoothCommand.PIT; // 'b'
              break;
            case 'kaf':
              command = BluetoothCommand.KAF; // 'c'
              break;
            default:
              console.warn('⚠️ Unknown position for polling:', this.currentPosition);
              this.isPolling = false;
              return;
          }
        }
        
        // Send command and read response
        await this.sendCommandAndReadData(command);
      } catch (error) {
        console.error('❌ Error in polling:', error);
        console.error('❌ Error type:', typeof error);
        console.error('❌ Error message:', error instanceof Error ? error.message : String(error));
        // Don't stop polling on error - continue trying
      } finally {
        this.isPolling = false;
      }
    }, this.POLLING_INTERVAL);
  }
  
  // 🎯 POLLING: Stop continuous command sending
  private stopPolling(): void {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
      this.isPolling = false; // Reset flag
      console.log('🔄 Polling stopped');
    }
  }
  
  // 🎯 POLLING: Send command and read data response
  private async sendCommandAndReadData(command: BluetoothCommand): Promise<void> {
    // 🎯 DEVICE-LEVEL CHECK: Verify device is still connected before any operations
    if (!this.connectedDevice) {
      console.warn('⚠️ Cannot send command - device not available');
      return;
    }
    
    try {
      // Check device connection before proceeding
      const isConnected = await this.connectedDevice.isConnected();
      if (!isConnected) {
        console.warn('⚠️ Device disconnected - stopping polling');
        this.stopPolling();
        this.handleDisconnection('Device disconnected during command send').catch(() => {});
        return;
      }
    } catch (connectionCheckError) {
      console.warn('⚠️ Error checking device connection:', connectionCheckError);
      this.stopPolling();
      this.handleDisconnection('Connection check failed').catch(() => {});
      return;
    }
    
    // Only proceed if characteristic exists
    if (!this.dataCharacteristic) {
      console.warn('⚠️ Cannot send command - characteristic not available');
      return;
    }
    
    try {
      // Send the command - catch timeout errors and continue
      const commandString = String(command);
      try {
        await this.sendData(commandString, false);
      } catch (writeError) {
        // Check if it's a disconnection error
        const errorMsg = writeError instanceof Error ? writeError.message : String(writeError);
        if (
          errorMsg.includes('disconnected') ||
          errorMsg.includes('not connected') ||
          errorMsg.includes('Device disconnected')
        ) {
          console.warn('⚠️ Device disconnected during write - stopping polling');
          this.stopPolling();
          this.handleDisconnection('Device disconnected during write').catch(() => {});
          return;
        }
        
        // If write times out, log but continue - device might still respond
        if (errorMsg.includes('timeout') || errorMsg.includes('timed out')) {
          console.warn('⚠️ Write timeout (continuing anyway):', errorMsg);
          // Continue to read - device might have received the command
        } else {
          // For other errors, log and skip this cycle
          console.error('❌ Write error in polling:', writeError);
          return;
        }
      }
      
      // Wait a bit longer to let device prepare response (increased from 10ms to 20ms)
      await new Promise<void>(resolve => setTimeout(() => resolve(), 20));
      
      // 🎯 DEVICE-LEVEL CHECK: Verify device is still connected before reading
      try {
        const isStillConnected = await this.connectedDevice.isConnected();
        if (!isStillConnected) {
          console.warn('⚠️ Device disconnected before read - stopping polling');
          this.stopPolling();
          this.handleDisconnection('Device disconnected before read').catch(() => {});
          return;
        }
      } catch (connectionCheckError) {
        console.warn('⚠️ Error checking device connection before read:', connectionCheckError);
        this.stopPolling();
        this.handleDisconnection('Connection check failed before read').catch(() => {});
        return;
      }
      
      // Read the characteristic value
      if (!this.dataCharacteristic) {
        console.warn('⚠️ Cannot read - dataCharacteristic is null');
        return;
      }
      
      if (!this.dataCharacteristic.isReadable) {
        console.warn('⚠️ Characteristic is not readable');
        return;
      }
      
      try {
        const readValue = await this.dataCharacteristic.read();
        
        if (readValue && readValue.value) {
          // Process the data
          try {
            const decoded = atob(readValue.value);
            console.log('📥 Polling: Received data:', decoded);
            
            // Process the data (same as notification handler)
            this.handleUnifiedData(readValue.value);
          } catch (decodeError) {
            console.warn('⚠️ Could not decode polled data:', decodeError);
            console.warn('⚠️ Raw base64 value:', readValue.value);
          }
        } else {
          console.warn('⚠️ Read completed but no value received');
          console.warn('⚠️ ReadValue object:', readValue);
        }
      } catch (readError) {
        const readErrorMsg = readError instanceof Error ? readError.message : String(readError);
        
        // Check if it's a disconnection error
        if (
          readErrorMsg.includes('disconnected') ||
          readErrorMsg.includes('not connected') ||
          readErrorMsg.includes('Device disconnected')
        ) {
          console.warn('⚠️ Device disconnected during read - stopping polling');
          this.stopPolling();
          this.handleDisconnection('Device disconnected during read').catch(() => {});
          return;
        }
        
        console.error('❌ Error reading characteristic:', readError);
        console.error('❌ Read error type:', typeof readError);
        console.error('❌ Read error message:', readErrorMsg);
        // Don't throw - continue polling even if one read fails (unless it's a disconnection)
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      
      // Check if it's a disconnection error
      if (
        errorMsg.includes('disconnected') ||
        errorMsg.includes('not connected') ||
        errorMsg.includes('Device disconnected')
      ) {
        console.warn('⚠️ Device disconnected - stopping polling');
        this.stopPolling();
        this.handleDisconnection('Device disconnected').catch(() => {});
        return;
      }
      
      console.error('❌ Error in sendCommandAndReadData:', error);
      console.error('❌ Error type:', typeof error);
      console.error('❌ Error message:', errorMsg);
      // Don't throw - continue polling even if one operation fails (unless it's a disconnection)
    }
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
    this.isAllThreeMode = false; // Reset ALL_THREE mode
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

  isInAllThreeMode(): boolean {
    return this.isAllThreeMode;
  }

  // Disconnect and cleanup (manual disconnect)
  async disconnect(): Promise<void> {
    console.log('🔌 Manual disconnect requested');
    await this.handleDisconnection('User disconnected');
  }

  // 🎯 CLEANUP: Force cleanup when app closes or goes to background
  async cleanup(): Promise<void> {
    console.log('🧹 Starting BluetoothService cleanup...');
    
    try {
      // Stop polling immediately
      this.stopPolling();
      
      // Stop capture if active
      if (this.isCapturing) {
        this.isCapturing = false;
        this.flushPpgBatch();
        this.stopPpgBatchTimer();
      }
      
      // Handle disconnection if device is connected
      if (this.connectedDevice) {
        await this.handleDisconnection('App cleanup');
      } else {
        // Even if no device, clear any remaining state
      this.dataCharacteristic = null;
      this.dataSubscription = null;
        this.disconnectionSubscription = null;
      this.resetStateInternal();
      }
      
      console.log('✅ BluetoothService cleanup complete');
    } catch (error) {
      console.error('❌ Error during cleanup:', error);
      // Continue anyway - ensure state is cleared
      this.connectedDevice = null;
      this.dataCharacteristic = null;
      this.dataSubscription = null;
      this.disconnectionSubscription = null;
    }
  }

  destroy(): void {
    // Cleanup first, then destroy
    this.cleanup().then(() => {
    this.bleManager.destroy();
    }).catch(() => {
      // Even if cleanup fails, try to destroy
      this.bleManager.destroy();
    });
  }
}
