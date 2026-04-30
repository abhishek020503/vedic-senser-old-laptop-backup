// src/screens/ReadingScreen.tsx

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Alert,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppDispatch, useAppSelector } from '../store';
import { BluetoothService } from '../services/bluetooth/BluetoothService';
import { BluetoothCommand } from '../types/Bluetooth';
import { Position } from '../types/Readings';
import {
  startCapture,
  stopCapture,
  resetAllReadings,
  resetCurrentPosition,
  setCurrentPosition,
  initializeReading,
  moveToNextPosition,
  moveToPreviousPosition,
} from '../store/slices/readingSlice';
import { clearAllUserData } from '../store/slices/appSlice';
import {
  disconnected,
  selectConnectedDevice,
} from '../store/slices/bluetoothSlice';
import { ReadingScreenProps } from '../navigation/AppNavigator';
import { ExcelExportService } from '../services/export/ExcelExportService';
import { SubmissionSuccessDialog } from '../components/SubmissionSuccessDialog';
import { ReadingUtils } from '../services/data/ReadingUtils';
import { ApiService } from '../services/api/ApiService';
import { LivePpgChart } from '../components/charts/LivePpgChart';

export const ReadingScreen: React.FC<ReadingScreenProps> = ({ navigation }) => {
  const dispatch = useAppDispatch();
  const bluetoothService = BluetoothService.getInstance();
  const apiService = ApiService.getInstance(); // Added API service

  // Redux state
  const { isConnected, connectedDevice } = useAppSelector(
    state => state.bluetooth,
  );
  const {
    currentPosition,
    isCapturing,
    naadiReadings,
    readingCounts,
    latestNaadiReading,
    currentPressure,
    targetReadingsPerPosition,
  } = useAppSelector(state => state.reading);
  const { user } = useAppSelector(state => state.app);
  const { ppgReadings } = useAppSelector(state => state.reading);

  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false); // Added submission state
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const [submissionSummary, setSubmissionSummary] = useState<any>(null);
  const [showGraph, setShowGraph] = useState(false); // Toggle for graph view

  useEffect(() => {
    if (!isConnected) {
      Alert.alert(
        'Device Disconnected',
        'The device has been disconnected. Please reconnect to continue.',
        [
          {
            text: 'OK',
            onPress: () => {
              // Navigate back to device scan screen
              navigation.navigate('DeviceScan');
            },
          },
        ],
      );
      return;
    }

    // Initialize reading session
    dispatch(initializeReading());
  }, [isConnected, dispatch, navigation]);

  // Sync BluetoothService position with Redux state
  useEffect(() => {
    if (isConnected && currentPosition) {
      bluetoothService.syncPositionWithStore(currentPosition);
    }
  }, [currentPosition, isConnected]);

  // Handle close button (back button) - disconnect device and clear storage
  const handleCloseButton = async () => {
    Alert.alert(
      'Close Reading Session',
      'Are you sure you want to close this session? The device will be disconnected and all data will be cleared.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Close',
          style: 'destructive',
          onPress: async () => {
            try {
              // Closing reading session and disconnecting device
              
              // Stop any ongoing capture
              if (isCapturing) {
                bluetoothService.stopCaptureInternal();
              }
              
              // Disconnect from device
              await bluetoothService.disconnect();
              
              // Clear device from Redux store
              dispatch(disconnected());
              
              // Clear all user data and readings
              dispatch(clearAllUserData());
              dispatch(resetAllReadings());
              
              // Device disconnected and all data cleared
              
              // Navigate back to home screen
              navigation.navigate('Home');
            } catch (error) {
              // Error during close operation
              Alert.alert('Error', 'Failed to close session properly');
            }
          },
        },
      ]
    );
  };

  // Set up close button handler when component mounts
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      // Prevent default behavior of leaving the screen
      e.preventDefault();

      // Show confirmation dialog
      handleCloseButton();
    });

    return unsubscribe;
  }, [navigation, isCapturing]);

  // 🎯 CORE: Start Capture
  const handleStartCapture = async () => {
    if (!isConnected) {
      Alert.alert('Error', 'Device not connected');
      return;
    }

    const currentCount = readingCounts[currentPosition];
    if (currentCount >= targetReadingsPerPosition) {
      Alert.alert(
        'Position Complete',
        `${currentPosition.toUpperCase()} already has ${targetReadingsPerPosition} readings. Reset position to retake.`,
      );
      return;
    }

    try {
      console.log('📱 ========== UI: START CAPTURE START ==========');
      setIsLoading(true);
      await bluetoothService.startCapture();
      dispatch(startCapture());
      console.log('✅ UI: Start capture successful');
      console.log('✅ ========== UI: START CAPTURE SUCCESS ==========');
    } catch (error) {
      console.error('❌ ========== UI: START CAPTURE ERROR START ==========');
      console.error('❌ Error in handleStartCapture:', error);
      console.error('❌ Error type:', typeof error);
      console.error('❌ Error constructor:', error?.constructor?.name);
      console.error('❌ Error message:', error instanceof Error ? error.message : String(error));
      console.error('❌ Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      console.error('❌ ========== UI: START CAPTURE ERROR END ==========');
      const errorMessage = error instanceof Error ? error.message : String(error);
      Alert.alert('Error', `Failed to start capture: ${errorMessage}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 🎯 CORE: Stop Capture
  const handleStopCapture = async () => {
    // Prevent multiple calls
    if (isLoading) {
      return;
    }
    
    try {
      setIsLoading(true);
      bluetoothService.stopCaptureInternal();
      dispatch(stopCapture());
    } catch (error) {
      Alert.alert('Error', `Failed to stop capture: ${error}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 🎯 CORE: Start Capture All (ALL_THREE mode)
  const handleStartCaptureAll = async () => {
    if (!isConnected) {
      Alert.alert('Error', 'Device not connected');
      return;
    }

    // Check if any position has reached target
    const positions: Position[] = ['vat', 'pit', 'kaf'];
    const reachedTarget = positions.some(
      pos => readingCounts[pos] >= targetReadingsPerPosition
    );

    if (reachedTarget) {
      Alert.alert(
        'Position Complete',
        'One or more positions already have the target readings. Reset positions to retake.',
      );
      return;
    }

    try {
      console.log('📱 ========== UI: START CAPTURE ALL (ALL_THREE) START ==========');
      setIsLoading(true);
      
      // Set ALL_THREE mode first, then start capture
      // startCapture() will check isAllThreeMode and send the appropriate command
      // We need to set the mode before calling startCapture()
      // Since we can't set it directly, we'll send the command to set the mode,
      // but it won't start capture automatically anymore (we removed that)
      await bluetoothService.sendCommand(BluetoothCommand.ALL_THREE);
      
      // Now explicitly start capture - this will send the command again and start polling
      await bluetoothService.startCapture();
      dispatch(startCapture());
      
      console.log('✅ UI: Start capture all successful');
      console.log('✅ ========== UI: START CAPTURE ALL SUCCESS ==========');
    } catch (error) {
      console.error('❌ ========== UI: START CAPTURE ALL ERROR START ==========');
      console.error('❌ Error in handleStartCaptureAll:', error);
      console.error('❌ Error type:', typeof error);
      console.error('❌ Error constructor:', error?.constructor?.name);
      console.error('❌ Error message:', error instanceof Error ? error.message : String(error));
      console.error('❌ Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      console.error('❌ ========== UI: START CAPTURE ALL ERROR END ==========');
      const errorMessage = error instanceof Error ? error.message : String(error);
      Alert.alert('Error', `Failed to start capture all: ${errorMessage}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 🎯 NOTE: Intensity controls removed - new 3-sensor device doesn't support intensity
  // The device uses numeric commands (1, 2, 3, 4) for sensor selection instead

  const handleExportData = async () => {
    if (!user) {
      Alert.alert('Error', 'User information not found');
      return;
    }

    try {
      setIsLoading(true);

      await ExcelExportService.exportToExcel(
        naadiReadings,
        ppgReadings, // You'll need to get this from Redux state
        user,
        currentPosition,
      );

      Alert.alert('Success', 'Data exported successfully');
    } catch (error) {
      Alert.alert('Export Failed', `Failed to export data: ${error}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 🎯 CORE: Position Navigation - Uses VAT/PIT/KAF commands directly
  const handleNextPosition = async () => {
    if (!isConnected) {
      Alert.alert('Error', 'Device not connected');
      return;
    }

    if (isCapturing) {
      Alert.alert('Error', 'Stop capture before changing position');
      return;
    }

    try {
      // Determine next position
      const positions: Position[] = ['vat', 'pit', 'kaf'];
      const currentIndex = positions.indexOf(currentPosition);
      const nextIndex = currentIndex + 1;
      
      if (nextIndex >= positions.length) {
        Alert.alert('Info', 'Already at last position (KAF)');
        return;
      }

      const nextPosition = positions[nextIndex];
      let command: BluetoothCommand;

      // Send the appropriate command for the next position
      switch (nextPosition) {
        case 'vat':
          command = BluetoothCommand.VAT;
          break;
        case 'pit':
          command = BluetoothCommand.PIT;
          break;
        case 'kaf':
          command = BluetoothCommand.KAF;
          break;
        default:
          throw new Error(`Unknown position: ${nextPosition}`);
      }

      console.log(`📤 Navigating to ${nextPosition.toUpperCase()} position...`);
      await bluetoothService.sendCommand(command);
      
      // Update Redux state to next position
      dispatch(moveToNextPosition());
      
      // Position sync will happen automatically via useEffect
      console.log(`✅ Moved to ${nextPosition.toUpperCase()} position`);
    } catch (error) {
      console.error('❌ ========== UI: NEXT POSITION ERROR START ==========');
      console.error('❌ Error moving to next position:', error);
      console.error('❌ Error type:', typeof error);
      console.error('❌ Error constructor:', error?.constructor?.name);
      console.error('❌ Error message:', error instanceof Error ? error.message : String(error));
      console.error('❌ Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      console.error('❌ ========== UI: NEXT POSITION ERROR END ==========');
      const errorMessage = error instanceof Error ? error.message : String(error);
      Alert.alert('Error', `Failed to move to next position: ${errorMessage}`);
    }
  };

  const handlePreviousPosition = async () => {
    if (!isConnected) {
      Alert.alert('Error', 'Device not connected');
      return;
    }

    if (isCapturing) {
      Alert.alert('Error', 'Stop capture before changing position');
      return;
    }

    try {
      // Determine previous position
      const positions: Position[] = ['vat', 'pit', 'kaf'];
      const currentIndex = positions.indexOf(currentPosition);
      const prevIndex = currentIndex - 1;
      
      if (prevIndex < 0) {
        Alert.alert('Info', 'Already at first position (VAT)');
        return;
      }

      const prevPosition = positions[prevIndex];
      let command: BluetoothCommand;

      // Send the appropriate command for the previous position
      switch (prevPosition) {
        case 'vat':
          command = BluetoothCommand.VAT;
          break;
        case 'pit':
          command = BluetoothCommand.PIT;
          break;
        case 'kaf':
          command = BluetoothCommand.KAF;
          break;
        default:
          throw new Error(`Unknown position: ${prevPosition}`);
      }

      console.log(`📤 Navigating to ${prevPosition.toUpperCase()} position...`);
      await bluetoothService.sendCommand(command);
      
      // Update Redux state to previous position
      dispatch(moveToPreviousPosition());
      
      // Position sync will happen automatically via useEffect
      console.log(`✅ Moved to ${prevPosition.toUpperCase()} position`);
    } catch (error) {
      console.error('❌ ========== UI: PREVIOUS POSITION ERROR START ==========');
      console.error('❌ Error moving to previous position:', error);
      console.error('❌ Error type:', typeof error);
      console.error('❌ Error constructor:', error?.constructor?.name);
      console.error('❌ Error message:', error instanceof Error ? error.message : String(error));
      console.error('❌ Error stack:', error instanceof Error ? error.stack : 'No stack trace');
      console.error('❌ ========== UI: PREVIOUS POSITION ERROR END ==========');
      const errorMessage = error instanceof Error ? error.message : String(error);
      Alert.alert('Error', `Failed to move to previous position: ${errorMessage}`);
    }
  };

  // 🎯 CORE: Reset Operations
  const handleResetDevice = async () => {
    if (isCapturing) {
      Alert.alert('Error', 'Stop capture before resetting');
      return;
    }

    Alert.alert('Reset All', 'This will clear all data from all positions and return to VAT. Continue?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset All',
        style: 'destructive',
        onPress: async () => {
          try {
            setIsLoading(true);
            
            // Reset all reading counts in BluetoothService first
            bluetoothService.resetAllReadingCounts();
            
            // Reset all data in Redux state (this also sets position to VAT)
            dispatch(resetAllReadings());
            
            // Explicitly set position to VAT in Redux (redundant but ensures it's set)
            dispatch(setCurrentPosition('vat'));
            
            // Sync BluetoothService position to VAT
            bluetoothService.syncPositionWithStore('vat');
            
            // Send VAT command ('a') to device to navigate to VAT position
            if (isConnected) {
              try {
                console.log('📤 Sending VAT command (a) to device after reset...');
                await bluetoothService.sendCommand(BluetoothCommand.VAT);
                console.log('✅ VAT command sent successfully');
              } catch (error) {
                console.warn('⚠️ Error sending VAT command to device:', error);
                // Continue even if device command fails
              }
            }
            
            console.log('✅ Reset All: All data cleared, position set to VAT, and VAT command sent');
          } catch (error) {
            console.error('❌ ========== UI: RESET DEVICE ERROR START ==========');
            console.error('❌ Error in handleResetDevice:', error);
            console.error('❌ Error type:', typeof error);
            console.error('❌ Error constructor:', error?.constructor?.name);
            console.error('❌ Error message:', error instanceof Error ? error.message : String(error));
            console.error('❌ Error stack:', error instanceof Error ? error.stack : 'No stack trace');
            console.error('❌ ========== UI: RESET DEVICE ERROR END ==========');
            const errorMessage = error instanceof Error ? error.message : String(error);
            Alert.alert('Error', `Failed to reset device: ${errorMessage}`);
          } finally {
            setIsLoading(false);
          }
        },
      },
    ]);
  };

  // Submit to Server functionality
  const handleSubmitToServer = async () => {
    if (!user) {
      Alert.alert('Error', 'User information not found');
      return;
    }

    // Collect all PPG readings from all positions
    const allPpgReadings = [
      ...ppgReadings.vat,
      ...ppgReadings.pit,
      ...ppgReadings.kaf,
    ];

    if (allPpgReadings.length === 0) {
      Alert.alert('Cannot Submit', 'No PPG readings to submit');
      return;
    }

    if (!user.barcodeId && !user.phoneNumber) {
      Alert.alert('Cannot Submit', 'User must have a barcode ID or phone number');
      return;
    }

    // Count readings by position
    const vatCount = ppgReadings.vat.length;
    const pitCount = ppgReadings.pit.length;
    const kafCount = ppgReadings.kaf.length;

    // Show confirmation dialog
    Alert.alert(
      'Submit to Server',
      `Submit ${allPpgReadings.length} PPG readings to server?\n\nUser: ${user.name}\nID: ${user.barcodeId || user.phoneNumber}\n\nReadings:\nVAT: ${vatCount}\nPIT: ${pitCount}\nKAF: ${kafCount}\n\nThis will send data to:\nmadmachines.datasyndicate.in`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit',
          style: 'default',
          onPress: performSubmission,
        },
      ],
    );
  };

  const performSubmission = async () => {
    if (!user || !connectedDevice) {
      Alert.alert('Error', 'Missing user or device information');
      return;
    }

    try {
      setIsSubmitting(true);

      // Collect all PPG readings from all positions
      const allPpgReadings = [
        ...ppgReadings.vat,
        ...ppgReadings.pit,
        ...ppgReadings.kaf,
      ];

      if (allPpgReadings.length === 0) {
        Alert.alert('Error', 'No PPG readings to submit');
        return;
      }

      // Submit PPG readings to server
      await apiService.submitPpgReadings({
        readings: allPpgReadings,
        user: user,
        deviceId: connectedDevice.id,
      });

      // Create summary for dialog
      const vatCount = ppgReadings.vat.length;
      const pitCount = ppgReadings.pit.length;
      const kafCount = ppgReadings.kaf.length;
      
      setSubmissionSummary({
        totalReadings: allPpgReadings.length,
        vatCount,
        pitCount,
        kafCount,
      });
      setShowSuccessDialog(true);
    } catch (error) {
      console.error('Submission error:', error);

      Alert.alert(
        'Submission Failed',
        `Failed to submit PPG data to server:\n\n${
          error instanceof Error ? error.message : 'Unknown error'
        }\n\nPlease check your internet connection and try again.`,
        [
          { text: 'Cancel' },
          {
            text: 'Retry',
            onPress: performSubmission,
          },
        ],
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetCurrentPosition = () => {
    if (isCapturing) {
      Alert.alert('Error', 'Stop capture before resetting position');
      return;
    }

    Alert.alert(
      'Reset Position',
      `This will clear all stored data for ${currentPosition.toUpperCase()} position. Continue?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            // Reset reading count in BluetoothService for current position
            bluetoothService.resetPositionReadingCount(currentPosition);
            
            // Reset all data for current position in Redux state
            // This clears: naadiReadings, ppgReadings, readingCounts for current position
            dispatch(resetCurrentPosition());
            
            console.log(`✅ Reset ${currentPosition.toUpperCase()}: Data cleared for current position`);
          },
        },
      ],
    );
  };

  // 🎯 CORE: Turn Off Device
  const handleTurnOffDevice = async () => {
    if (!isConnected) {
      Alert.alert('Error', 'Device not connected');
      return;
    }

    Alert.alert(
      'Turn Off Device',
      'Are you sure you want to turn off the device? This will send the OFF command to shut down the device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Turn Off',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsLoading(true);
              
              // Stop any ongoing capture first
              if (isCapturing) {
                bluetoothService.stopCaptureInternal();
                dispatch(stopCapture());
              }
              
              // Send OFF command to device
              console.log('📤 Sending OFF command to device...');
              await bluetoothService.sendCommand(BluetoothCommand.OFF);
              console.log('✅ OFF command sent successfully');
              
              Alert.alert(
                'Device Turned Off',
                'The OFF command has been sent to the device. The device should now be switched off.',
                [{ text: 'OK' }]
              );
            } catch (error) {
              console.error('❌ Error sending OFF command:', error);
              const errorMessage = error instanceof Error ? error.message : String(error);
              Alert.alert('Error', `Failed to turn off device: ${errorMessage}`);
            } finally {
              setIsLoading(false);
            }
          },
        },
      ],
    );
  };

  if (!isConnected) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>Device Not Connected</Text>
          <Text style={styles.errorSubtext}>
            Please return to scan and connect to your VPKx device
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView style={styles.scrollView}>
        {/* 📱 Device Header */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>VPKx Reading Session</Text>
          <Text style={styles.deviceInfo}>
            Connected to {connectedDevice?.name}
          </Text>
          <View style={styles.statusBadge}>
            <Text style={styles.statusText}>
              {isCapturing ? '🔴 CAPTURING' : '⚪ IDLE'}
            </Text>
          </View>
        </View>

        {/* 🎛️ Intensity Selection - Removed for 3-sensor device */}
        {/* The new device uses numeric commands (1, 2, 3, 4) for sensor selection */}

        {/* 🎮 Control Buttons */}
        <View style={styles.controlsContainer}>
          {/* Primary Controls */}
          <View style={styles.primaryControls}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.startButton,
                (isCapturing || isLoading) && styles.disabledButton,
              ]}
              onPress={handleStartCapture}
              disabled={isCapturing || isLoading}
            >
              <Text style={styles.buttonText}>
                {isLoading ? 'Starting...' : 'Start Capture'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.button,
                styles.stopButton,
                (!isCapturing || isLoading) && styles.disabledButton,
              ]}
              onPress={handleStopCapture}
              disabled={!isCapturing || isLoading}
            >
              <Text style={styles.buttonText}>
                Stop Capture {!isCapturing ? '(Not Capturing)' : ''}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Read All Button */}
          <View style={styles.readAllContainer}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.readAllButton,
                (isCapturing || isLoading) && styles.disabledButton,
              ]}
              onPress={handleStartCaptureAll}
              disabled={isCapturing || isLoading}
            >
              <Text style={styles.buttonText}>
                {isLoading ? 'Starting...' : 'Read All Positions'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Position Navigation Controls */}
          <View style={styles.navigationControls}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.navButton,
                (isCapturing || isLoading) && styles.disabledButton,
              ]}
              onPress={handlePreviousPosition}
              disabled={isCapturing || isLoading || currentPosition === 'vat'}
            >
              <Text style={styles.buttonText}>◀ Previous</Text>
            </TouchableOpacity>

            <View style={styles.positionIndicator}>
              <Text style={styles.positionText}>
                {currentPosition.toUpperCase()}
              </Text>
            </View>

            <TouchableOpacity
              style={[
                styles.button,
                styles.navButton,
                (isCapturing || isLoading) && styles.disabledButton,
              ]}
              onPress={handleNextPosition}
              disabled={isCapturing || isLoading || currentPosition === 'kaf'}
            >
              <Text style={styles.buttonText}>Next ▶</Text>
            </TouchableOpacity>
          </View>

          {/* Reset Controls */}
          <View style={styles.resetControls}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.resetButton,
                isCapturing && styles.disabledButton,
              ]}
              onPress={handleResetCurrentPosition}
              disabled={isCapturing}
            >
              <Text style={styles.buttonText}>
                Reset {currentPosition.toUpperCase()}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.button,
                styles.resetButton,
                isCapturing && styles.disabledButton,
              ]}
              onPress={handleResetDevice}
              disabled={isCapturing}
            >
              <Text style={styles.buttonText}>Reset All</Text>
            </TouchableOpacity>
          </View>

          {/* Turn Off Device Control */}
          {/* <View style={styles.resetControls}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.offButton,
                (isCapturing || isLoading) && styles.disabledButton,
              ]}
              onPress={handleTurnOffDevice}
              disabled={isCapturing || isLoading}
            >
              <Text style={styles.buttonText}>
                {isLoading ? 'Turning Off...' : 'Turn Off Device'}
              </Text>
            </TouchableOpacity>
          </View> */}
          <View style={styles.resetControls}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.resetButton,
                (isCapturing || isLoading) && styles.disabledButton,
              ]}
              onPress={handleExportData}
              // disabled={isCapturing || isLoading}
            >
              <Text style={styles.buttonText}>
                {isLoading ? 'Exporting...' : 'Export Data'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* NEW: Submit to Server Button */}
          <View style={styles.resetControls}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.submitButton,
                (isCapturing || isLoading || isSubmitting) &&
                  styles.disabledButton,
              ]}
              onPress={handleSubmitToServer}
              disabled={isCapturing || isLoading || isSubmitting}
            >
              <Text style={styles.buttonText}>
                {isSubmitting ? 'Submitting...' : 'Submit to Server'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Graph Toggle Button */}
          <View style={styles.graphToggleContainer}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.graphToggleButton,
                showGraph && styles.graphToggleButtonActive,
              ]}
              onPress={() => setShowGraph(!showGraph)}
            >
              <Text style={styles.buttonText}>
                {showGraph ? '📊 Hide Graph' : '📈 Show Graph'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Live Graph View */}
        {showGraph && (
          <LivePpgChart
            ppgReadings={ppgReadings}
            currentPosition={currentPosition}
            isAllThreeMode={bluetoothService.isInAllThreeMode()}
            isCapturing={isCapturing}
          />
        )}

        {/* 📈 Session Summary */}
        <View style={styles.summaryContainer}>
          <Text style={styles.sectionTitle}>Session Summary</Text>
          
          {/* User Information */}
          {user && (
            <>
              <Text style={styles.summarySubtitle}>User Information:</Text>
              <Text style={styles.summaryText}>
                Name: {user.name || 'N/A'}
              </Text>
              <Text style={styles.summaryText}>
                Phone: {user.phoneNumber || 'N/A'}
              </Text>
            </>
          )}
          
          {/* PPG Readings Count */}
          <Text style={styles.summarySubtitle}>PPG Readings:</Text>
          <Text style={styles.summaryText}>
            VAT: {ppgReadings.vat.length.toLocaleString()} readings
          </Text>
          <Text style={styles.summaryText}>
            PITTA: {ppgReadings.pit.length.toLocaleString()} readings
          </Text>
          <Text style={styles.summaryText}>
            KAPHA: {ppgReadings.kaf.length.toLocaleString()} readings
          </Text>
          <Text style={styles.totalText}>
            Total: {(ppgReadings.vat.length + ppgReadings.pit.length + ppgReadings.kaf.length).toLocaleString()} readings
          </Text>
        </View>
      </ScrollView>

      {/* Success Dialog */}
      {submissionSummary && user && (
        <SubmissionSuccessDialog
          visible={showSuccessDialog}
          onClose={() => {
            // Reset all data and navigate back to home
            // Resetting all data after successful submission
            
            // Clear user data
            dispatch(clearAllUserData());
            
            // Reset all readings
            dispatch(resetAllReadings());
            
            // Reset device state
            bluetoothService.resetDevice();
            
            // Close dialog
            setShowSuccessDialog(false);
            setSubmissionSummary(null);
            
            // Navigate back to home screen
            navigation.navigate('Home');
            
            // All data reset and navigated to home screen
          }}
          user={user}
          summary={submissionSummary.summary}
          totalReadings={submissionSummary.totalReadings}
        />
      )}
    </SafeAreaView>
  );
};

// Position Card Component

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  scrollView: {
    flex: 1,
    padding: 16,
  },
  header: {
    backgroundColor: '#2196F3',
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 4,
  },
  deviceInfo: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.8)',
    marginBottom: 8,
  },
  statusBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 16,
  },
  statusText: {
    color: 'white',
    fontWeight: '600',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
    color: '#333',
  },
  controlsContainer: {
    marginBottom: 20,
  },
  primaryControls: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  navigationControls: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    justifyContent: 'space-between',
  },
  navButton: {
    flex: 1,
    backgroundColor: '#2196F3',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    margin: 4,
    alignItems: 'center',
  },
  positionIndicator: {
    flex: 0.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E3F2FD',
    borderRadius: 8,
    paddingVertical: 12,
    margin: 4,
  },
  positionText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2196F3',
  },
  resetControls: {
    flexDirection: 'row',
  },
  button: {
    flex: 1,
    backgroundColor: '#2196F3',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    margin: 4,
    alignItems: 'center',
  },
  startButton: {
    backgroundColor: '#4CAF50',
  },
  stopButton: {
    backgroundColor: '#F44336',
  },
  readAllButton: {
    backgroundColor: '#FF9800',
  },
  readAllContainer: {
    marginTop: 12,
    marginBottom: 12,
  },
  resetButton: {
    backgroundColor: '#9E9E9E',
  },
  offButton: {
    backgroundColor: '#D32F2F',
  },
  disabledButton: {
    backgroundColor: '#CCCCCC',
    opacity: 0.6,
  },
  buttonText: {
    color: 'white',
    fontWeight: '600',
    fontSize: 14,
  },
  summaryContainer: {
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  summaryText: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  summarySubtitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginTop: 12,
    marginBottom: 8,
  },
  submitButton: {
    backgroundColor: '#8BC34A',
  },
  graphToggleButton: {
    backgroundColor: '#9C27B0',
  },
  graphToggleButtonActive: {
    backgroundColor: '#7B1FA2',
  },
  graphToggleContainer: {
    marginTop: 12,
    marginBottom: 12,
  },
  totalText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 8,
  },
  exportStatus: {
    backgroundColor: '#E8F5E8',
    borderRadius: 6,
    padding: 8,
    marginTop: 12,
  },
  exportStatusText: {
    fontSize: 12,
    color: '#2E7D32',
    fontWeight: '600',
    textAlign: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  errorText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#F44336',
    marginBottom: 8,
  },
  errorSubtext: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
  },
  intensitySelectionContainer: {
    backgroundColor: '#F8F9FA',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E9ECEF',
  },
  intensitySelectionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#495057',
    marginBottom: 12,
    textAlign: 'center',
  },
  intensitySelectionButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  intensitySelectionButton: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#DEE2E6',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  intensitySelectionActive: {
    backgroundColor: '#E3F2FD',
    borderColor: '#2196F3',
    borderWidth: 3,
    shadowOpacity: 0.15,
    elevation: 3,
  },
  intensitySelectionText: {
    color: '#212529',
    fontWeight: '600',
    fontSize: 14,
  },
});
