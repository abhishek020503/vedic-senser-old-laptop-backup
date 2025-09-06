// src/screens/DeviceScanScreen.tsx

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  SafeAreaView,
  ActivityIndicator,
  RefreshControl,
  Animated,
  Easing,
} from 'react-native';
import { useAppDispatch, useAppSelector } from '../store';
import { BluetoothService } from '../services/bluetooth/BluetoothService';
import { BleDevice } from '../types/Bluetooth';
import {
  startScanning,
  stopScanning,
  addDiscoveredDevice,
  clearDiscoveredDevices,
  startConnecting,
  connectionSuccess,
  connectionFailed,
  setScanError,
} from '../store/slices/bluetoothSlice';
import { DeviceScanScreenProps } from '../navigation/AppNavigator';

const DeviceScanScreen: React.FC<DeviceScanScreenProps> = ({ navigation }) => {
  const dispatch = useAppDispatch();
  const bluetoothService = BluetoothService.getInstance();

  // Redux state
  const { user } = useAppSelector(state => state.app);
  const {
    discoveredDevices,
    isScanning,
    isConnecting,
    connectionError,
    scanError,
  } = useAppSelector(state => state.bluetooth);

  const [permissionsGranted, setPermissionsGranted] = useState(false);
  const [bluetoothEnabled, setBluetoothEnabled] = useState(false);
  const [scanAnimation] = useState(new Animated.Value(0));

  useEffect(() => {
    initializeBluetoothSetup();

    // Cleanup on unmount
    return () => {
      if (isScanning) {
        bluetoothService.stopScanning();
        dispatch(stopScanning());
      }
    };
  }, []);

  useEffect(() => {
    // Animate scanning indicator
    if (isScanning) {
      Animated.loop(
        Animated.timing(scanAnimation, {
          toValue: 1,
          duration: 2000,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      ).start();
    } else {
      scanAnimation.stopAnimation();
      scanAnimation.setValue(0);
    }
  }, [isScanning]);

  const initializeBluetoothSetup = async () => {
    try {
      // Request permissions
      const permissionsOk = await bluetoothService.requestPermissions();
      setPermissionsGranted(permissionsOk);

      if (!permissionsOk) {
        console.log('Bluetooth permissions denied');
        return;
      }

      // Check Bluetooth state
      const bluetoothOk = await bluetoothService.checkBluetoothState();
      setBluetoothEnabled(bluetoothOk);

      if (bluetoothOk) {
        // Auto-start scanning if everything is ready
        startDeviceScan();
      }
    } catch (error) {
      console.error('Bluetooth setup error:', error);
    }
  };

  const startDeviceScan = async () => {
    if (!permissionsGranted || !bluetoothEnabled) {
      console.log('Setup required before scanning');
      return;
    }

    try {
      dispatch(startScanning());
      dispatch(clearDiscoveredDevices());

      await bluetoothService.startScanning(
        // onDeviceFound callback
        (device: BleDevice) => {
          console.log('Device found:', device);
          dispatch(addDiscoveredDevice(device));
        },
        // onError callback
        (error: string) => {
          console.error('Scan error:', error);
          dispatch(setScanError(error));
        },
      );
    } catch (error) {
      console.error('Start scanning error:', error);
      dispatch(setScanError(`Failed to start scanning: ${error}`));
    }
  };

  const stopDeviceScan = async () => {
    try {
      await bluetoothService.stopScanning();
      dispatch(stopScanning());
    } catch (error) {
      console.error('Stop scanning error:', error);
    }
  };

  const connectToDevice = async (device: BleDevice) => {
    if (isConnecting) return;

    try {
      dispatch(startConnecting(device));

      await bluetoothService.connectToDevice(
        device.id,
        // onSuccess callback
        (connectedDevice: BleDevice) => {
          console.log('Connected to device:', connectedDevice);
          dispatch(connectionSuccess(connectedDevice));

          // 🎯 NAVIGATE TO READING SCREEN
          setTimeout(() => {
            navigation.navigate('ReadingScreen');
          }, 500); // Small delay to show connection success
        },
        // onError callback
        (error: string) => {
          console.error('Connection error:', error);
          dispatch(connectionFailed(error));
        },
      );
    } catch (error) {
      console.error('Connect to device error:', error);
      dispatch(connectionFailed(`Connection failed: ${error}`));
    }
  };

  const getSignalStrengthColor = (rssi: number): string => {
    if (rssi > -50) return '#4CAF50'; // Strong - Green
    if (rssi > -70) return '#FF9800'; // Medium - Orange
    return '#F44336'; // Weak - Red
  };

  const getSignalStrengthText = (rssi: number): string => {
    if (rssi > -50) return 'Strong';
    if (rssi > -70) return 'Medium';
    return 'Weak';
  };

  const renderDeviceItem = ({ item }: { item: BleDevice }) => (
    <TouchableOpacity
      style={[styles.deviceCard, isConnecting && styles.deviceCardDisabled]}
      onPress={() => connectToDevice(item)}
      disabled={isConnecting}
    >
      <View style={styles.deviceInfo}>
        <View style={styles.deviceHeader}>
          <Text style={styles.deviceName}>{item.name}</Text>
          <View
            style={[
              styles.signalBadge,
              { backgroundColor: getSignalStrengthColor(item.rssi) },
            ]}
          >
            <Text style={styles.signalText}>
              {getSignalStrengthText(item.rssi)}
            </Text>
          </View>
        </View>

        <Text style={styles.deviceId}>ID: {item.id}</Text>
        <Text style={styles.rssiText}>Signal: {item.rssi} dBm</Text>

        <View style={styles.compatibilityBadge}>
          <Text style={styles.compatibilityText}>VPKx Compatible</Text>
        </View>
      </View>

      {isConnecting ? (
        <ActivityIndicator size="small" color="#2196F3" />
      ) : (
        <Text style={styles.connectButton}>Connect →</Text>
      )}
    </TouchableOpacity>
  );

  const renderEmptyList = () => (
    <View style={styles.emptyContainer}>
      <Text style={styles.emptyIcon}>📡</Text>
      <Text style={styles.emptyTitle}>
        {isScanning ? 'Searching for VPKx devices...' : 'No VPKx devices found'}
      </Text>
      <Text style={styles.emptySubtitle}>
        {isScanning
          ? 'Please wait while we scan for nearby devices'
          : 'Make sure your VPKx device is powered on and in pairing mode'}
      </Text>
      {!isScanning && (
        <TouchableOpacity style={styles.retryButton} onPress={startDeviceScan}>
          <Text style={styles.retryButtonText}>Scan Again</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  if (!permissionsGranted || !bluetoothEnabled) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.setupContainer}>
          <Text style={styles.setupIcon}>⚙️</Text>
          <Text style={styles.setupTitle}>Setup Required</Text>
          <Text style={styles.setupText}>
            {!permissionsGranted && 'Bluetooth permissions are required.'}
            {!bluetoothEnabled && 'Please enable Bluetooth.'}
          </Text>
          <TouchableOpacity
            style={styles.setupButton}
            onPress={initializeBluetoothSetup}
          >
            <Text style={styles.setupButtonText}>Retry Setup</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Connect VPKx Device</Text>
        {user && (
          <View style={styles.userInfo}>
            <Text style={styles.userName}>{user.name}</Text>
            <Text style={styles.userSubtext}>
              ID: {user.barcodeId || user.phoneNumber || 'Unknown'}
            </Text>
          </View>
        )}
      </View>

      {/* Scan Status */}
      <View style={styles.statusContainer}>
        <View style={styles.statusHeader}>
          <View style={styles.statusTitleContainer}>
            <Text style={styles.statusTitle}>
              {isScanning ? 'Scanning...' : 'Available Devices'}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.scanButton, isScanning && styles.scanButtonActive]}
            onPress={isScanning ? stopDeviceScan : startDeviceScan}
            disabled={isConnecting}
          >
            {isScanning && !isConnecting ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <Text style={styles.scanButtonText}>
                {discoveredDevices.length > 0 ? 'Refresh' : 'Start Scan'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {(scanError || connectionError) && (
          <View style={styles.errorContainer}>
            <Text style={styles.errorText}>{scanError || connectionError}</Text>
          </View>
        )}
      </View>

      {/* Device List */}
      <FlatList
        style={styles.deviceList}
        data={discoveredDevices}
        renderItem={renderDeviceItem}
        keyExtractor={item => item.id}
        ListEmptyComponent={renderEmptyList}
        refreshControl={
          <RefreshControl
            refreshing={isScanning}
            onRefresh={startDeviceScan}
            colors={['#2196F3']}
          />
        }
      />

      {/* Footer Info */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>
          Make sure your VPKx device is powered on and in pairing mode.
        </Text>
        <Text style={styles.footerSubtext}>
          Only devices with the correct service UUID will appear.
        </Text>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 8,
  },
  userInfo: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 8,
    padding: 12,
  },
  userName: {
    fontSize: 16,
    fontWeight: '600',
    color: 'white',
  },
  userSubtext: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 2,
  },
  statusContainer: {
    backgroundColor: 'white',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  statusHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  scanningIcon: {
    fontSize: 20,
  },
  statusTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  scanButton: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 6,
    minWidth: 80,
    alignItems: 'center',
  },
  scanButtonActive: {
    backgroundColor: '#FF9800',
  },
  scanButtonText: {
    color: 'white',
    fontWeight: '600',
    fontSize: 14,
  },
  errorContainer: {
    backgroundColor: '#ffebee',
    borderRadius: 6,
    padding: 12,
    marginTop: 12,
  },
  errorText: {
    color: '#c62828',
    fontSize: 14,
  },
  deviceList: {
    flex: 1,
    paddingHorizontal: 16,
  },
  deviceCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  deviceCardDisabled: {
    opacity: 0.6,
  },
  deviceInfo: {
    flex: 1,
  },
  deviceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  deviceName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    flex: 1,
  },
  signalBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  signalText: {
    color: 'white',
    fontSize: 10,
    fontWeight: '600',
  },
  deviceId: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  rssiText: {
    fontSize: 12,
    color: '#666',
    marginBottom: 8,
  },
  compatibilityBadge: {
    backgroundColor: '#e8f5e8',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  compatibilityText: {
    color: '#2e7d32',
    fontSize: 10,
    fontWeight: '600',
  },
  connectButton: {
    color: '#2196F3',
    fontWeight: '600',
    fontSize: 16,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingTop: 80,
  },
  emptyIcon: {
    fontSize: 64,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    textAlign: 'center',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  retryButton: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  retryButtonText: {
    color: 'white',
    fontWeight: '600',
  },
  footer: {
    backgroundColor: 'white',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  footerText: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
    marginBottom: 4,
  },
  footerSubtext: {
    fontSize: 11,
    color: '#999',
    textAlign: 'center',
  },
  setupContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  setupIcon: {
    fontSize: 64,
    marginBottom: 16,
  },
  setupTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  setupText: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 22,
  },
  setupButton: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  setupButtonText: {
    color: 'white',
    fontWeight: '600',
    fontSize: 16,
  },
});

export default DeviceScanScreen;
