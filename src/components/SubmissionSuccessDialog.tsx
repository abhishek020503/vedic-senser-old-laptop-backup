// src/components/SubmissionSuccessDialog.tsx

import React from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { User } from '../types/User';
import { ReadingSummary } from '../types/Readings';

interface SubmissionSuccessDialogProps {
  visible: boolean;
  onClose: () => void;
  user: User;
  summary: ReadingSummary;
  totalReadings: number;
}

export const SubmissionSuccessDialog: React.FC<SubmissionSuccessDialogProps> = ({
  visible,
  onClose,
  user,
  summary,
  totalReadings,
}) => {
  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          <ScrollView style={styles.scrollView}>
            {/* Header */}
            <View style={styles.header}>
              <Text style={styles.title}>✅ Submission Successful</Text>
              <Text style={styles.subtitle}>
                {totalReadings} readings submitted to server
              </Text>
            </View>

            {/* User Details */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>User Information</Text>
              <View style={styles.userInfo}>
                <View style={styles.infoRow}>
                  <Text style={styles.label}>Name:</Text>
                  <Text style={styles.value}>{user.name}</Text>
                </View>
                {user.barcodeId && (
                  <View style={styles.infoRow}>
                    <Text style={styles.label}>Barcode ID:</Text>
                    <Text style={styles.value}>{user.barcodeId}</Text>
                  </View>
                )}
                {user.phoneNumber && (
                  <View style={styles.infoRow}>
                    <Text style={styles.label}>Phone:</Text>
                    <Text style={styles.value}>{user.phoneNumber}</Text>
                  </View>
                )}
              </View>
            </View>

            {/* Average Values */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Average Values</Text>
              <View style={styles.averagesContainer}>
                <View style={styles.averageCard}>
                  <Text style={styles.positionLabel}>VAT</Text>
                  <Text style={styles.averageValue}>
                    {summary.vatAverage.toFixed(2)}
                  </Text>
                  <Text style={styles.averageUnit}>units</Text>
                </View>

                <View style={styles.averageCard}>
                  <Text style={styles.positionLabel}>PIT</Text>
                  <Text style={styles.averageValue}>
                    {summary.pitAverage.toFixed(2)}
                  </Text>
                  <Text style={styles.averageUnit}>units</Text>
                </View>

                <View style={styles.averageCard}>
                  <Text style={styles.positionLabel}>KAF</Text>
                  <Text style={styles.averageValue}>
                    {summary.kafAverage.toFixed(2)}
                  </Text>
                  <Text style={styles.averageUnit}>units</Text>
                </View>
              </View>
            </View>

            {/* Session Summary */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Session Summary</Text>
              <View style={styles.summaryInfo}>
                <View style={styles.infoRow}>
                  <Text style={styles.label}>Total Readings:</Text>
                  <Text style={styles.value}>{summary.totalReadings}</Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.label}>Completed At:</Text>
                  <Text style={styles.value}>
                    {new Date(summary.completedAt).toLocaleString()}
                  </Text>
                </View>
              </View>
            </View>
          </ScrollView>

          {/* Close Button */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.closeButton} onPress={onClose}>
              <Text style={styles.closeButtonText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  dialog: {
    backgroundColor: 'white',
    borderRadius: 16,
    maxHeight: '80%',
    width: '100%',
    maxWidth: 400,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  scrollView: {
    maxHeight: '70%',
  },
  header: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    alignItems: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2E7D32',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    color: '#666',
  },
  section: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  userInfo: {
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    padding: 12,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  label: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
  },
  value: {
    fontSize: 14,
    color: '#333',
    fontWeight: '600',
  },
  averagesContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  averageCard: {
    flex: 1,
    backgroundColor: '#F8F9FA',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E9ECEF',
  },
  positionLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#666',
    marginBottom: 4,
  },
  averageValue: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2E7D32',
  },
  averageUnit: {
    fontSize: 10,
    color: '#666',
    marginTop: 2,
  },
  summaryInfo: {
    backgroundColor: '#F8F9FA',
    borderRadius: 8,
    padding: 12,
  },
  footer: {
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
  },
  closeButton: {
    backgroundColor: '#2E7D32',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  closeButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
});
