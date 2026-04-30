// src/services/api/ApiService.ts

import { User, UserUtils } from '../../types/User';
import { NaadiReading, PpgReading } from '../../types/Readings';

export class ApiService {
  private static readonly BASE_URL =
    'https://madmachines.datasyndicate.in/v1/api';
  private static readonly TIMEOUT = 30000; // 30 seconds

  private static instance: ApiService;

  public static getInstance(): ApiService {
    if (!ApiService.instance) {
      ApiService.instance = new ApiService();
    }
    return ApiService.instance;
  }

  /**
   * Submit Naadi readings to server - Individual API calls with shared batch_id
   * Each reading is sent as a separate API request but shares the same batch_id
   */
  public async submitReadings({
    readings,
    user,
    deviceId,
  }: {
    readings: NaadiReading[];
    user: User;
    deviceId: string;
  }): Promise<void> {
    // Validate inputs
    if (readings.length === 0) {
      throw new Error('No readings to submit');
    }

    if (!UserUtils.hasValidId(user)) {
      throw new Error('User must have valid barcodeId or phoneNumber');
    }

    // Generate a single batch_id for all readings in this submission
    const batchId = Date.now();

    try {
      // Submitting readings to server individually

      // Submit all readings concurrently using Promise.all()

      const apiPromises = readings.map(async (reading, index) => {
        const payload = {
          pulses: [this.naadiReadingToJson(reading)],
          batch_id: batchId,
          user_id: UserUtils.getUserId(user),
          pulse_assessor: user.phoneNumber || '',
          device_id: deviceId,
        };

        try {
          const response = await this.makeRequest('/pulse-data', 'POST', payload);
          
          if (response.status !== 200 && response.status !== 201) {
            throw new Error(
              `Server returned ${response.status}: ${response.statusText} for reading ${index + 1}`,
            );
          }

          return { success: true, index: index + 1 };
        } catch (error) {
          throw new Error(`Failed to submit reading ${index + 1}: ${error}`);
        }
      });

      // Wait for all API calls to complete
      const results = await Promise.all(apiPromises);
      
      // All readings submitted successfully
    } catch (error) {
      // API submission failed during individual reading upload
      // NO CACHING - throw error immediately
      throw error;
    }
  }

  /**
   * PPG API submission method
   */
  public async submitPpgReadings({
    readings,
    user,
    deviceId,
  }: {
    readings: PpgReading[];
    user: User;
    deviceId: string;
  }): Promise<void> {
    if (readings.length === 0) {
      throw new Error('No PPG readings to submit');
    }

    if (!UserUtils.hasValidId(user)) {
      throw new Error('User must have valid barcodeId or phoneNumber');
    }

    // Generate a single batch_id for all readings in this submission
    const batchId = Date.now();

    // Group readings by position for better organization
    const readingsByPosition = {
      vat: readings.filter(r => r.position === 'vat'),
      pit: readings.filter(r => r.position === 'pit'),
      kaf: readings.filter(r => r.position === 'kaf'),
    };

    const payload = {
      ppg_data: readings.map((r) => this.ppgReadingToJson(r)),
      batch_id: batchId,
      user_id: UserUtils.getUserId(user),
      device_id: deviceId,
      counts: {
        vat: readingsByPosition.vat.length,
        pit: readingsByPosition.pit.length,
        kaf: readingsByPosition.kaf.length,
        total: readings.length,
      },
    };

    try {
      const response = await this.makeRequest('/ppg-data', 'POST', payload);
      
      if (response.status === 200 || response.status === 201) {
        console.log(`✅ PPG readings submitted successfully: ${readings.length} readings`);
        console.log(`   VAT: ${readingsByPosition.vat.length}, PIT: ${readingsByPosition.pit.length}, KAF: ${readingsByPosition.kaf.length}`);
      } else {
        throw new Error(`Server returned ${response.status}: ${response.statusText}`);
      }
    } catch (error) {
      console.log(`❌ PPG API submission failed: ${error}`);
      throw error;
    }
  }

  /**
   * Make HTTP request with timeout and error handling
   */
  private async makeRequest(
    endpoint: string,
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    data?: any,
  ): Promise<Response> {
    const url = `${ApiService.BASE_URL}${endpoint}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), ApiService.TIMEOUT);

    try {
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: data ? JSON.stringify(data) : undefined,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      return response;
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new Error('Request timeout - server took too long to respond');
        }
        throw new Error(`Network error: ${error.message}`);
      }

      throw new Error('Unknown network error occurred');
    }
  }

  /**
   * Convert NaadiReading to JSON format matching Flutter implementation
   */
  private naadiReadingToJson(reading: NaadiReading): any {
    return {
      metric_name: reading.metricName,
      amount: reading.amount,
      timestamp: reading.timestamp,
      pressure: reading.pressure,
    };
  }

  /**
   * Convert PpgReading to JSON format for API submission
   */
  private ppgReadingToJson(reading: PpgReading): any {
    return {
      position: reading.position,
      red: reading.red,
      ir: reading.ir,
      timestamp: reading.timestamp,
    };
  }

  /**
   * Get submission status for debugging
   */
  public getSubmissionStatus(
    readings: NaadiReading[],
    user: User,
  ): {
    canSubmit: boolean;
    reason?: string;
    readingCount: number;
    userId: string;
  } {
    const canSubmit = readings.length > 0 && UserUtils.hasValidId(user);
    let reason: string | undefined;

    if (readings.length === 0) {
      reason = 'No readings available to submit';
    } else if (!UserUtils.hasValidId(user)) {
      reason = 'User must have valid Customer ID or Phone Number';
    }

    return {
      canSubmit,
      reason,
      readingCount: readings.length,
      userId: UserUtils.getUserId(user),
    };
  }
}
