// src/utils/helper.ts - App-wide utility functions

import { Platform, Alert } from 'react-native';
import { PERMISSIONS, request, RESULTS, check } from 'react-native-permissions';
import { BleManager } from 'react-native-ble-plx';

/**
 * Request Bluetooth permissions (Android & iOS)
 * @returns Promise<boolean> - true if all permissions granted
 */
export async function requestBluetoothPermissions(): Promise<boolean> {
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

/**
 * Check if Bluetooth is enabled
 * @param bleManager - BleManager instance
 * @returns Promise<boolean> - true if Bluetooth is powered on
 */
export async function checkBluetoothState(
  bleManager: BleManager,
): Promise<boolean> {
  try {
    const state = await bleManager.state();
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

/**
 * Request storage permissions (for file operations)
 * @returns Promise<boolean> - true if permissions granted
 */
export async function requestStoragePermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true; // iOS doesn't need explicit storage permissions for Downloads
  }

  try {
    // For Android 13+ (API 33+), we don't need WRITE_EXTERNAL_STORAGE
    if (Platform.Version >= 33) {
      return true;
    }

    // Check if permission is already granted
    const writePermission = await check(
      PERMISSIONS.ANDROID.WRITE_EXTERNAL_STORAGE,
    );
    const readPermission = await check(
      PERMISSIONS.ANDROID.READ_EXTERNAL_STORAGE,
    );

    if (
      writePermission === RESULTS.GRANTED &&
      readPermission === RESULTS.GRANTED
    ) {
      return true;
    }

    // Request permissions
    const writeResult = await request(
      PERMISSIONS.ANDROID.WRITE_EXTERNAL_STORAGE,
    );
    const readResult = await request(
      PERMISSIONS.ANDROID.READ_EXTERNAL_STORAGE,
    );

    return writeResult === RESULTS.GRANTED && readResult === RESULTS.GRANTED;
  } catch (error) {
    console.error('Storage permission error:', error);
    return false;
  }
}

/**
 * Convert various data types to base64 string
 * For Uint8Array/ArrayBuffer: Converts raw bytes directly to base64 (no string conversion)
 * For string/number: Converts to string then base64
 * @param data - Data to convert (string, number, Uint8Array, or ArrayBuffer)
 * @returns Base64 encoded string
 */
export function convertToBase64(
  data: string | number | Uint8Array | ArrayBuffer,
): string {
  try {
    // Validate input
    if (data === null || data === undefined) {
      throw new Error('Cannot convert null or undefined to base64');
    }

    // 🎯 For Uint8Array/ArrayBuffer: Convert raw bytes directly to base64
    // This preserves the integer byte values (e.g., 1 stays as byte 0x01, not string "1")
    if (data instanceof Uint8Array) {
      // Validate Uint8Array is not empty
      if (data.length === 0) {
        throw new Error('Cannot convert empty Uint8Array to base64');
      }

      // Convert Uint8Array directly to base64 without string conversion
      // This ensures integer 1 is sent as byte 0x01, not as string "1"
      // Use Array.from() to avoid potential spread operator issues with large arrays
      const binaryString = String.fromCharCode.apply(null, Array.from(data));
      
      if (typeof btoa !== 'undefined') {
        try {
          return btoa(binaryString);
        } catch (btoaError) {
          console.error('❌ btoa failed for Uint8Array:', btoaError);
          throw new Error(`btoa encoding failed: ${btoaError instanceof Error ? btoaError.message : String(btoaError)}`);
        }
      } else {
        // Fallback: Try react-native-base64
        try {
          // @ts-ignore
          const base64 = require('react-native-base64');
          if (base64 && base64.encode) {
            return base64.encode(binaryString);
          }
        } catch (requireError) {
          console.warn('⚠️ react-native-base64 not available:', requireError);
        }
        throw new Error('No base64 encoding method available (btoa not found)');
      }
    } else if (data instanceof ArrayBuffer) {
      // ArrayBuffer: Convert to Uint8Array first, then to base64
      if (data.byteLength === 0) {
        throw new Error('Cannot convert empty ArrayBuffer to base64');
      }

      const uint8Array = new Uint8Array(data);
      const binaryString = String.fromCharCode.apply(null, Array.from(uint8Array));
      
      if (typeof btoa !== 'undefined') {
        try {
          return btoa(binaryString);
        } catch (btoaError) {
          console.error('❌ btoa failed for ArrayBuffer:', btoaError);
          throw new Error(`btoa encoding failed: ${btoaError instanceof Error ? btoaError.message : String(btoaError)}`);
        }
      } else {
        // Fallback: Try react-native-base64
        try {
          // @ts-ignore
          const base64 = require('react-native-base64');
          if (base64 && base64.encode) {
            return base64.encode(binaryString);
          }
        } catch (requireError) {
          console.warn('⚠️ react-native-base64 not available:', requireError);
        }
        throw new Error('No base64 encoding method available (btoa not found)');
      }
    }

    // 🎯 For string/number: Convert to string first, then base64
    let stringData: string;
    if (typeof data === 'string') {
      stringData = data;
    } else if (typeof data === 'number') {
      // For numbers, convert to string (but this path shouldn't be used for commands)
      // Commands should be sent as Uint8Array to preserve integer byte values
      if (!isFinite(data)) {
        throw new Error('Cannot convert non-finite number to base64');
      }
      stringData = data.toString();
    } else {
      // Fallback: Convert to string
      stringData = String(data);
    }

    // Validate string is not empty (empty strings are valid, but log for debugging)
    if (stringData.length === 0) {
      console.warn('⚠️ Converting empty string to base64');
    }

    // Use btoa for base64 encoding (available in React Native)
    if (typeof btoa !== 'undefined') {
      try {
        return btoa(stringData);
      } catch (btoaError) {
        console.error('❌ btoa failed for string:', btoaError);
        console.error('  - String length:', stringData.length);
        console.error('  - String preview:', stringData.substring(0, 100));
        throw new Error(`btoa encoding failed: ${btoaError instanceof Error ? btoaError.message : String(btoaError)}`);
      }
    } else {
      // Fallback: Try react-native-base64 if btoa not available
      try {
        // @ts-ignore
        const base64 = require('react-native-base64');
        if (base64 && base64.encode) {
          return base64.encode(stringData);
        } else if (base64 && typeof base64 === 'function') {
          return base64(stringData);
        }
      } catch (requireError) {
        console.warn('⚠️ react-native-base64 not available:', requireError);
      }
      throw new Error('No base64 encoding method available (btoa not found)');
    }
  } catch (error) {
    console.error('❌ Error converting to base64:', error);
    console.error('  - Input type:', typeof data);
    console.error('  - Input value:', data);
    console.error('  - Is Uint8Array:', data instanceof Uint8Array);
    console.error('  - Is ArrayBuffer:', data instanceof ArrayBuffer);
    throw new Error(
      `Failed to convert data to base64: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

