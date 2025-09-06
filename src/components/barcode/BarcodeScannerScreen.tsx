// src/components/barcode/BarcodeScannerScreen.tsx
import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  StatusBar,
  Modal,
} from 'react-native';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  useCodeScanner,
} from 'react-native-vision-camera';

interface BarcodeScannerScreenProps {
  visible: boolean;
  onBarcodeScanned: (value: string) => void;
  onClose: () => void;
}

export const BarcodeScannerScreen: React.FC<BarcodeScannerScreenProps> = ({
  visible,
  onBarcodeScanned,
  onClose,
}) => {
  const device = useCameraDevice('back');
  const { hasPermission, requestPermission } = useCameraPermission();
  const [isScanning, setIsScanning] = useState(true);
  const scanTimeoutRef = useRef<number | null>(null);

  // Code scanner configuration
  const codeScanner = useCodeScanner({
    codeTypes: [
      'qr',
      'ean-13',
      'ean-8',
      'upc-a',
      'upc-e',
      'code-128',
      'code-39',
      'code-93',
      'codabar',
      'itf',
      'data-matrix',
      'pdf-417',
      'aztec',
    ],
    onCodeScanned: codes => {
      if (!isScanning || codes.length === 0) return;

      const code = codes[0];
      if (code.value && code.value.trim()) {
        setIsScanning(false);

        // Clear any existing timeout
        if (scanTimeoutRef.current) {
          clearTimeout(scanTimeoutRef.current);
        }

        // Add a small delay to prevent multiple rapid scans
        scanTimeoutRef.current = setTimeout(() => {
          onBarcodeScanned(code.value!);
        }, 500);
      }
    },
  });

  // Request camera permission when modal becomes visible
  useEffect(() => {
    if (visible && hasPermission === false) {
      requestPermission().then(granted => {
        if (!granted) {
          Alert.alert(
            'Camera Permission Required',
            'Camera access is required to scan barcodes.',
            [
              { text: 'Cancel', onPress: onClose },
              {
                text: 'Grant Permission',
                onPress: () => requestPermission(),
              },
            ],
          );
        }
      });
    }
  }, [visible, hasPermission, requestPermission, onClose]);

  // Reset scanning state when modal opens
  useEffect(() => {
    if (visible) {
      setIsScanning(true);
    }
  }, [visible]);

  // Cleanup timeout on unmount or when modal closes
  useEffect(() => {
    if (!visible && scanTimeoutRef.current) {
      clearTimeout(scanTimeoutRef.current);
      scanTimeoutRef.current = null;
    }

    return () => {
      if (scanTimeoutRef.current) {
        clearTimeout(scanTimeoutRef.current);
      }
    };
  }, [visible]);

  // Handle manual entry
  const handleManualEntry = () => {
    Alert.prompt(
      'Enter Manually',
      'Enter the barcode value:',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'OK',
          onPress: (text?: string) => {
            if (text && text.trim()) {
              onBarcodeScanned(text.trim());
            }
          },
        },
      ],
      'plain-text',
    );
  };

  const renderContent = () => {
    if (hasPermission === null) {
      return (
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>
            Requesting camera permission...
          </Text>
        </View>
      );
    }

    if (hasPermission === false) {
      return (
        <View style={styles.loadingContainer}>
          <Text style={styles.errorText}>Camera access denied</Text>
          <TouchableOpacity style={styles.button} onPress={onClose}>
            <Text style={styles.buttonText}>Close</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (!device) {
      return (
        <View style={styles.loadingContainer}>
          <Text style={styles.errorText}>No camera device found</Text>
          <TouchableOpacity style={styles.button} onPress={onClose}>
            <Text style={styles.buttonText}>Close</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <>
        <Camera
          style={styles.camera}
          device={device}
          isActive={visible && hasPermission}
          codeScanner={codeScanner}
        />

        {/* Overlay */}
        <View style={styles.overlay}>
          <View style={styles.header}>
            <TouchableOpacity style={styles.closeButton} onPress={onClose}>
              <Text style={styles.closeButtonText}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.scanArea}>
            <View style={styles.scanFrame} />
            <Text style={styles.instructionText}>
              {isScanning
                ? 'Position the barcode/QR code within the frame'
                : 'Processing...'}
            </Text>
          </View>

          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.manualButton}
              onPress={handleManualEntry}
            >
              <Text style={styles.manualButtonText}>Enter Manually</Text>
            </TouchableOpacity>
          </View>
        </View>
      </>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#000" />
        {renderContent()}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  camera: {
    flex: 1,
    width: '100%',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
  },
  loadingText: {
    color: 'white',
    fontSize: 16,
    textAlign: 'center',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    padding: 20,
    paddingTop: 50,
  },
  closeButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    borderRadius: 20,
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButtonText: {
    color: 'white',
    fontSize: 20,
    fontWeight: 'bold',
  },
  scanArea: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scanFrame: {
    width: 250,
    height: 250,
    borderWidth: 2,
    borderColor: '#00FF00',
    borderRadius: 10,
  },
  instructionText: {
    color: 'white',
    fontSize: 16,
    textAlign: 'center',
    marginTop: 20,
    paddingHorizontal: 40,
  },
  footer: {
    padding: 20,
    alignItems: 'center',
  },
  manualButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 25,
  },
  manualButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  errorText: {
    color: 'white',
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 20,
  },
  button: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 8,
  },
  buttonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
});
