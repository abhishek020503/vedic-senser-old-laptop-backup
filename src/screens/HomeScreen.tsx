// src/screens/HomeScreen.tsx

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppDispatch, useAppSelector } from '../store';
import {
  setLoading,
  setError,
  setUser,
  clearAllUserData,
} from '../store/slices/appSlice';
import { User, UserUtils } from '../types/User';
import { HomeScreenProps } from '../navigation/AppNavigator';
import { BarcodeScannerScreen } from '../components/barcode/BarcodeScannerScreen';

const HomeScreen: React.FC<HomeScreenProps> = ({ navigation }) => {
  const dispatch = useAppDispatch();

  // Redux state
  const { user, isLoading, error } = useAppSelector(state => state.app);

  // Local form state
  const [name, setName] = useState('');
  const [barcodeId, setBarcodeId] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [intensity, setIntensity] = useState('');
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);

  // Load saved user data on component mount
  useEffect(() => {
    if (user) {
      setName(user.name);
      setIntensity(user.intensity);
      setBarcodeId(user.barcodeId || '');
      setPhoneNumber(user.phoneNumber || '');
    }
  }, [user]);

  // Clear error when user starts typing
  useEffect(() => {
    if (error) {
      dispatch(setError(null));
    }
  }, [name, intensity, barcodeId, phoneNumber]);

  const validateAndSave = (): boolean => {
    const userData: Partial<User> = {
      name: name.trim(),
      intensity: intensity.trim(),
      barcodeId: barcodeId.trim() || undefined,
      phoneNumber: phoneNumber.trim() || undefined,
    };

    const validationErrors = UserUtils.validateUser(userData);

    if (validationErrors.length > 0) {
      setFormErrors(validationErrors);
      return false;
    }

    setFormErrors([]);
    return true;
  };

  const handleSaveAndProceed = async () => {
    if (!validateAndSave()) {
      return;
    }

    dispatch(setLoading(true));

    try {
      const newUser: User = {
        name: name.trim(),
        intensity: intensity.trim(),
        barcodeId: barcodeId.trim() || undefined,
        phoneNumber: phoneNumber.trim() || undefined,
      };

      dispatch(setUser(newUser));

      // Navigate to device scanning
      navigation.navigate('DeviceScan');
    } catch (err) {
      dispatch(setError('Failed to save user data'));
    } finally {
      dispatch(setLoading(false));
    }
  };

  const handleClearUserAndStartFresh = () => {
    Alert.alert(
      'Clear All Data',
      'This will remove all user data. Are you sure?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: () => {
            dispatch(clearAllUserData());
            setName('');
            setIntensity('');
            setBarcodeId('');
            setPhoneNumber('');
            setFormErrors([]);
            Alert.alert('Success', 'All data cleared - Starting fresh');
          },
        },
      ],
    );
  };

  const handleBarcodePress = () => {
    Alert.alert('Scan Barcode', 'Choose how to enter Customer ID:', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Scan with Camera',
        onPress: () => setShowBarcodeScanner(true),
      },
      {
        text: 'Enter Manually',
        onPress: () => {
          Alert.prompt(
            'Customer ID',
            'Enter the customer ID manually:',
            text => {
              if (text) {
                setBarcodeId(text);
              }
            },
          );
        },
      },
    ]);
  };

  const handleBarcodeScanned = (value: string) => {
    setBarcodeId(value);
    setShowBarcodeScanner(false);
    Alert.alert('Success', `Barcode scanned: ${value}`);
  };

  const handleCloseBarcodeScanner = () => {
    setShowBarcodeScanner(false);
  };

  const renderErrorMessages = () => {
    if (error || formErrors.length > 0) {
      const errors = error ? [error] : formErrors;
      return (
        <View style={styles.errorContainer}>
          <Text style={styles.errorIcon}>⚠️</Text>
          <View style={styles.errorContent}>
            {errors.map((err, index) => (
              <Text key={index} style={styles.errorText}>
                {err}
              </Text>
            ))}
          </View>
          <TouchableOpacity
            style={styles.dismissButton}
            onPress={() => {
              dispatch(setError(null));
              setFormErrors([]);
            }}
          >
            <Text style={styles.dismissText}>✕</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return null;
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>VedicSensor</Text>
            <Text style={styles.headerSubtitle}>
              Ayurvedic pulse analysis with dual data streams
            </Text>
          </View>

          {/* Error Messages */}
          {renderErrorMessages()}

          {/* User Form */}
          <View style={styles.formCard}>
            <Text style={styles.formTitle}>User Information</Text>

            {/* Name Field */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Full Name *</Text>
              <TextInput
                style={styles.textInput}
                value={name}
                onChangeText={setName}
                placeholder="Enter your full name"
                editable={!isLoading}
              />
            </View>
            {/* Intensity Field */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Intensity *</Text>
              <TextInput
                style={styles.textInput}
                value={intensity}
                onChangeText={setIntensity}
                placeholder="Enter intensity level"
                editable={!isLoading}
              />
            </View>

            {/* Identifier Section */}
            <Text style={styles.sectionTitle}>Identifier (Choose one)</Text>

            {/* Barcode ID Field */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Customer ID / Barcode</Text>
              <View style={styles.inputWithButton}>
                <TextInput
                  style={[styles.textInput, styles.textInputWithButton]}
                  value={barcodeId}
                  onChangeText={setBarcodeId}
                  placeholder="Optional - or use phone number below"
                  editable={!isLoading}
                />
                <TouchableOpacity
                  style={styles.scanButton}
                  onPress={handleBarcodePress}
                  disabled={isLoading}
                >
                  <Text style={styles.scanButtonText}>📷</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Phone Number Field */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Phone Number</Text>
              <TextInput
                style={styles.textInput}
                value={phoneNumber}
                onChangeText={setPhoneNumber}
                placeholder="Optional - or use customer ID above"
                keyboardType="phone-pad"
                editable={!isLoading}
              />
            </View>

            <Text style={styles.helpText}>
              Note: Provide either Customer ID or Phone Number (at least one is
              required)
            </Text>
          </View>

          {/* Current User Status */}
          {user && (
            <View style={styles.statusCard}>
              <Text style={styles.statusIcon}>✅</Text>
              <View style={styles.statusContent}>
                <Text style={styles.statusTitle}>
                  Current User: {user.name}
                </Text>
                <Text style={styles.statusSubtitle}>
                  ID: {UserUtils.getExportName(user)}
                </Text>
              </View>
            </View>
          )}
          {/* Barcode Scanner Modal */}
          <BarcodeScannerScreen
            visible={showBarcodeScanner}
            onBarcodeScanned={handleBarcodeScanned}
            onClose={handleCloseBarcodeScanner}
          />

          {/* Action Buttons */}
          <View style={styles.buttonContainer}>
            <TouchableOpacity
              style={[styles.primaryButton, isLoading && styles.disabledButton]}
              onPress={handleSaveAndProceed}
              disabled={isLoading}
            >
              <Text style={styles.primaryButtonText}>
                {isLoading ? 'Saving...' : 'Connect to VPKx Device'}
              </Text>
            </TouchableOpacity>

            {user && (
              <TouchableOpacity
                style={[
                  styles.secondaryButton,
                  isLoading && styles.disabledButton,
                ]}
                onPress={handleClearUserAndStartFresh}
                disabled={isLoading}
              >
                <Text style={styles.secondaryButtonText}>
                  Clear User & Start Fresh
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Info Section */}
          <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Reading Process</Text>
            <Text style={styles.infoText}>• Fill user information above</Text>
            <Text style={styles.infoText}>
              • Connect to VPKx Bluetooth device
            </Text>
            <Text style={styles.infoText}>
              • Commands: Reset(r) → Start(s) → Next(w)/Previous(p)
            </Text>
            <Text style={styles.infoText}>
              • Take readings: Vata → Pitta → Kapha (30 each)
            </Text>
            <Text style={styles.infoText}>
              • Export data and submit to server
            </Text>
            <Text style={styles.infoSubtext}>
              Target: 30 readings per position (90 total){'\n'}
              Data: Separated Naadi + PPG streams with timestamps
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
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
    backgroundColor: '#4A90E2',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.8)',
    textAlign: 'center',
  },
  errorContainer: {
    backgroundColor: '#FFEBEE',
    borderWidth: 1,
    borderColor: '#F44336',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  errorIcon: {
    fontSize: 20,
    marginRight: 8,
  },
  errorContent: {
    flex: 1,
  },
  errorText: {
    color: '#D32F2F',
    fontSize: 14,
    marginBottom: 2,
  },
  dismissButton: {
    padding: 4,
  },
  dismissText: {
    color: '#D32F2F',
    fontSize: 18,
    fontWeight: 'bold',
  },
  formCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  formTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
    marginTop: 8,
    marginBottom: 8,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: '#333',
    marginBottom: 6,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#FAFAFA',
  },
  inputWithButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  textInputWithButton: {
    flex: 1,
    marginRight: 8,
  },
  scanButton: {
    backgroundColor: '#4A90E2',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    width: 48,
  },
  scanButtonText: {
    fontSize: 20,
  },
  helpText: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
    marginTop: 8,
  },
  statusCard: {
    backgroundColor: '#E8F5E8',
    borderWidth: 1,
    borderColor: '#4CAF50',
    borderRadius: 8,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  statusIcon: {
    fontSize: 20,
    marginRight: 12,
  },
  statusContent: {
    flex: 1,
  },
  statusTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2E7D32',
    marginBottom: 2,
  },
  statusSubtitle: {
    fontSize: 12,
    color: '#4CAF50',
  },
  buttonContainer: {
    marginBottom: 16,
  },
  primaryButton: {
    backgroundColor: '#4A90E2',
    paddingVertical: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 12,
  },
  primaryButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButton: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#FF9800',
    paddingVertical: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#FF9800',
    fontSize: 16,
    fontWeight: '600',
  },
  disabledButton: {
    opacity: 0.6,
  },
  infoCard: {
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 16,
    marginBottom: 32,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  infoText: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
    paddingLeft: 8,
  },
  infoSubtext: {
    fontSize: 12,
    color: '#999',
    fontStyle: 'italic',
    marginTop: 8,
    paddingLeft: 8,
  },
});

export default HomeScreen;
