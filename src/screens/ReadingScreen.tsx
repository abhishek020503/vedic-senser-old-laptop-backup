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
  moveToNextPosition,
  moveToPreviousPosition,
  resetAllReadings,
  resetCurrentPosition,
  initializeReading,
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
  const [currentIntensity, setCurrentIntensity] = useState<'High' | 'Medium' | 'Low'>('Medium');

  useEffect(() => {
    if (!isConnected) {
      Alert.alert(
        'Device Disconnected',
        'Please reconnect to your VPKx device.',
      );
      return;
    }

    // Initialize reading session
    dispatch(initializeReading());
  }, [isConnected, dispatch]);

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
      setIsLoading(true);
      await bluetoothService.startCapture();
      dispatch(startCapture());
    } catch (error) {
      Alert.alert('Error', `Failed to start capture: ${error}`);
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

  // 🎯 CORE: Intensity Control
  const handleIntensityChange = async (intensityCommand: BluetoothCommand) => {
    if (!isConnected) {
      Alert.alert('Error', 'Device not connected');
      return;
    }

    try {
      setIsLoading(true);
      await bluetoothService.sendCommand(intensityCommand);
      
      // Update current intensity display
      switch (intensityCommand) {
        case BluetoothCommand.INTENSITY_4f:
          setCurrentIntensity('High');
          break;
        case BluetoothCommand.INTENSITY_3f:
          setCurrentIntensity('Medium');
          break;
        case BluetoothCommand.INTENSITY_2f:
          setCurrentIntensity('Low');
          break;
      }
      
      console.log('📤 Intensity changed to:', intensityCommand, 'Display:', currentIntensity);
    } catch (error) {
      Alert.alert('Error', `Failed to change intensity: ${error}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 🎯 CORE: Position Navigation
  const handleNextPosition = async () => {
    if (isCapturing) {
      Alert.alert('Error', 'Stop capture before changing position');
      return;
    }

    const positions: Position[] = ['vat', 'pit', 'kaf'];
    const currentIndex = positions.indexOf(currentPosition);

    if (currentIndex < positions.length - 1) {
      try {
        setIsLoading(true);
        await bluetoothService.sendCommand(BluetoothCommand.NEXT);
        const newPosition = positions[currentIndex + 1];
        bluetoothService.setCurrentPosition(newPosition);
        dispatch(moveToNextPosition());
      } catch (error) {
        Alert.alert('Error', `Failed to move to next position: ${error}`);
      } finally {
        setIsLoading(false);
      }
    }
  };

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

  const handlePreviousPosition = async () => {
    if (isCapturing) {
      Alert.alert('Error', 'Stop capture before changing position');
      return;
    }

    const positions: Position[] = ['vat', 'pit', 'kaf'];
    const currentIndex = positions.indexOf(currentPosition);

    if (currentIndex > 0) {
      try {
        setIsLoading(true);
        await bluetoothService.sendCommand(BluetoothCommand.PREVIOUS);
        const newPosition = positions[currentIndex - 1];
        bluetoothService.setCurrentPosition(newPosition);
        dispatch(moveToPreviousPosition());
      } catch (error) {
        Alert.alert('Error', `Failed to move to previous position: ${error}`);
      } finally {
        setIsLoading(false);
      }
    }
  };

  // 🎯 CORE: Reset Operations
  const handleResetDevice = async () => {
    if (isCapturing) {
      Alert.alert('Error', 'Stop capture before resetting');
      return;
    }

    Alert.alert('Reset Device', 'Reset all positions and return to VAT?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: async () => {
          try {
            setIsLoading(true);
            await bluetoothService.resetDevice();
            bluetoothService.resetAllReadingCounts();
            dispatch(resetAllReadings());
          } catch (error) {
            Alert.alert('Error', `Failed to reset device: ${error}`);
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

    // Collect all Naadi readings from all positions
    const allNaadiReadings = [
      ...naadiReadings.vat,
      ...naadiReadings.pit,
      ...naadiReadings.kaf,
    ];

    // Get submission status
    const submissionStatus = apiService.getSubmissionStatus(
      allNaadiReadings,
      user,
    );

    if (!submissionStatus.canSubmit) {
      Alert.alert('Cannot Submit', submissionStatus.reason || 'Unknown error');
      return;
    }

    // Show confirmation dialog
    Alert.alert(
      'Submit to Server',
      `Submit ${submissionStatus.readingCount} readings to server?\n\nUser: ${user.name}\nID: ${submissionStatus.userId}\n\nThis will send data to:\nmadmachines.datasyndicate.in`,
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

      // Collect all Naadi readings from all positions
      const allNaadiReadings = [
        ...naadiReadings.vat,
        ...naadiReadings.pit,
        ...naadiReadings.kaf,
      ];

      // Submit to server (matches Flutter implementation)
      await apiService.submitReadings({
        readings: allNaadiReadings,
        user: user,
        deviceId: connectedDevice.id,
      });

      // Create summary for dialog
      const summary = ReadingUtils.createSummaryFromReadings(naadiReadings);
      setSubmissionSummary({
        summary,
        totalReadings: allNaadiReadings.length,
      });
      setShowSuccessDialog(true);
    } catch (error) {
      console.error('Submission error:', error);

      Alert.alert(
        'Submission Failed',
        `Failed to submit data to server:\n\n${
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
      `Reset ${currentPosition.toUpperCase()} position readings?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            bluetoothService.resetPositionReadingCount(currentPosition);
            dispatch(resetCurrentPosition());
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

  const positions: Position[] = ['vat', 'pit', 'kaf'];
  const currentIndex = positions.indexOf(currentPosition);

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

        {/* 🎛️ Intensity Selection */}
        <View style={styles.intensitySelectionContainer}>
          <Text style={styles.intensitySelectionLabel}>Sensor Intensity</Text>
          <View style={styles.intensitySelectionButtons}>
            <TouchableOpacity
              style={[
                styles.intensitySelectionButton,
                currentIntensity === 'High' && styles.intensitySelectionActive,
                isLoading && styles.disabledButton,
              ]}
              onPress={() => handleIntensityChange(BluetoothCommand.INTENSITY_4f)}
              disabled={isLoading}
            >
              <Text style={styles.intensitySelectionText}>4f</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.intensitySelectionButton,
                currentIntensity === 'Medium' && styles.intensitySelectionActive,
                isLoading && styles.disabledButton,
              ]}
              onPress={() => handleIntensityChange(BluetoothCommand.INTENSITY_3f)}
              disabled={isLoading}
            >
              <Text style={styles.intensitySelectionText}>3f</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.intensitySelectionButton,
                currentIntensity === 'Low' && styles.intensitySelectionActive,
                isLoading && styles.disabledButton,
              ]}
              onPress={() => handleIntensityChange(BluetoothCommand.INTENSITY_2f)}
              disabled={isLoading}
            >
              <Text style={styles.intensitySelectionText}>2f</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 🎯 Position Status Cards */}
        <View style={styles.positionContainer}>
          <Text style={styles.sectionTitle}>Position Progress</Text>
          <View style={styles.positionCards}>
            {positions.map(position => (
              <PositionCard
                key={position}
                position={position}
                count={readingCounts[position]}
                isActive={position === currentPosition}
                isComplete={
                  readingCounts[position] >= targetReadingsPerPosition
                }
                targetCount={targetReadingsPerPosition}
              />
            ))}
          </View>
        </View>

        {/* 📊 Current Reading Display */}
        <View style={styles.currentReadingContainer}>
          <Text style={styles.sectionTitle}>
            Current {currentPosition.toUpperCase()} Reading
          </Text>
          <View style={styles.readingCard}>
            {latestNaadiReading ? (
              <>
                <View style={styles.readingRow}>
                  <Text style={styles.readingLabel}>Value:</Text>
                  <Text style={styles.readingValue}>
                    {latestNaadiReading.amount.toFixed(2)}
                  </Text>
                </View>
                <View style={styles.readingRow}>
                  <Text style={styles.readingLabel}>Pressure:</Text>
                  <Text style={styles.readingValue}>
                    {currentPressure?.toFixed(2) || 'N/A'}
                  </Text>
                </View>
                <Text style={styles.timestamp}>
                  {new Date(latestNaadiReading.timestamp).toLocaleTimeString()}
                </Text>
              </>
            ) : (
              <Text style={styles.noReading}>No readings captured yet</Text>
            )}
          </View>
        </View>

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


          {/* Navigation Controls */}
          <View style={styles.navigationControls}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.navButton,
                (isCapturing || currentIndex === 0 || isLoading) &&
                  styles.disabledButton,
              ]}
              onPress={handlePreviousPosition}
              disabled={isCapturing || currentIndex === 0 || isLoading}
            >
              <Text style={styles.buttonText}>← Previous</Text>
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
                (isCapturing ||
                  currentIndex === positions.length - 1 ||
                  isLoading) &&
                  styles.disabledButton,
              ]}
              onPress={handleNextPosition}
              disabled={
                isCapturing ||
                currentIndex === positions.length - 1 ||
                isLoading
              }
            >
              <Text style={styles.buttonText}>Next →</Text>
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
        </View>

        {/* 📈 Progress Summary */}
        <View style={styles.summaryContainer}>
          <Text style={styles.sectionTitle}>Session Summary</Text>
          
          {/* Naadi Readings */}
          <Text style={styles.summarySubtitle}>Naadi Readings (30 per position):</Text>
          <Text style={styles.summaryText}>
            VAT: {readingCounts.vat}/30 readings
          </Text>
          <Text style={styles.summaryText}>
            PITTA: {readingCounts.pit}/30 readings
          </Text>
          <Text style={styles.summaryText}>
            KAPHA: {readingCounts.kaf}/30 readings
          </Text>
          <Text style={styles.totalText}>
            Naadi Total:{' '}
            {Object.values(readingCounts).reduce(
              (sum, count) => sum + count,
              0,
            )}
            /90 readings
          </Text>
          
          {/* PPG Readings */}
          <Text style={styles.summarySubtitle}>PPG Readings (5,000 per position):</Text>
          <Text style={styles.summaryText}>
            VAT: {ppgReadings.vat.length.toLocaleString()}/5,000 readings
          </Text>
          <Text style={styles.summaryText}>
            PITTA: {ppgReadings.pit.length.toLocaleString()}/5,000 readings
          </Text>
          <Text style={styles.summaryText}>
            KAPHA: {ppgReadings.kaf.length.toLocaleString()}/5,000 readings
          </Text>
          <Text style={styles.totalText}>
            PPG Total:{' '}
            {(ppgReadings.vat.length + ppgReadings.pit.length + ppgReadings.kaf.length).toLocaleString()}
            /15,000 readings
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
const PositionCard: React.FC<{
  position: Position;
  count: number;
  isActive: boolean;
  isComplete: boolean;
  targetCount: number;
}> = ({ position, count, isActive, isComplete, targetCount }) => {
  return (
    <View
      style={[
        styles.positionCard,
        isActive && styles.activeCard,
        isComplete && styles.completeCard,
      ]}
    >
      <Text style={styles.cardTitle}>{position.toUpperCase()}</Text>
      <Text style={styles.cardCount}>
        {count}/{targetCount}
      </Text>
      {isComplete && <Text style={styles.completeIcon}>✅</Text>}
    </View>
  );
};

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
  positionContainer: {
    marginBottom: 20,
  },
  positionCards: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  positionCard: {
    flex: 1,
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 12,
    margin: 4,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#e0e0e0',
  },
  activeCard: {
    borderColor: '#2196F3',
    backgroundColor: '#E3F2FD',
  },
  completeCard: {
    borderColor: '#4CAF50',
    backgroundColor: '#E8F5E8',
  },
  cardTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#666',
    marginBottom: 4,
  },
  cardCount: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
  },
  completeIcon: {
    fontSize: 16,
    marginTop: 4,
  },
  currentReadingContainer: {
    marginBottom: 20,
  },
  readingCard: {
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  readingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  readingLabel: {
    fontSize: 16,
    color: '#666',
  },
  readingValue: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  timestamp: {
    fontSize: 12,
    color: '#999',
    textAlign: 'right',
    marginTop: 8,
  },
  noReading: {
    fontSize: 16,
    color: '#999',
    textAlign: 'center',
    fontStyle: 'italic',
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
  navButton: {
    flex: 0.3,
    backgroundColor: '#FF9800',
  },
  resetButton: {
    backgroundColor: '#9E9E9E',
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
  positionIndicator: {
    flex: 0.4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E0E0E0',
    borderRadius: 8,
    margin: 4,
    paddingVertical: 12,
  },
  positionText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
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
