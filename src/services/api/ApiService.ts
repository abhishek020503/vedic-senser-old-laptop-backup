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
   * Submit Naadi readings to server - NO CACHING/RETRY MECHANISM
   * Matches Flutter implementation exactly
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
      console.log(
        `🌐 Submitting ${readings.length} Naadi readings to server individually...`,
      );
      console.log(`📊 User: ${user.name} (${UserUtils.getUserId(user)})`);
      console.log(`📱 Device: ${deviceId}`);
      console.log(`📦 Batch ID: ${batchId}`);

      for (const reading of readings) {
        const payload = {
          // Send a list containing the single reading
          pulses: [this.naadiReadingToJson(reading)],
          batch_id: batchId,
          user_id: UserUtils.getUserId(user),
          pulse_assessor: user.phoneNumber || '',
          device_id: deviceId,
        };

        console.log(
          `  -> Submitting reading for ${reading.metricName} at ${reading.timestamp}...`,
        );

        const response = await this.makeRequest('/pulse-data', 'POST', payload);

        if (response.status !== 200 && response.status !== 201) {
          // If any reading fails, throw an exception and stop the process
          throw new Error(
            `Server returned ${response.status} for a reading: ${response.statusText}`,
          );
        }
      }

      console.log(
        `✅ All ${readings.length} Naadi readings submitted successfully.`,
      );
    } catch (error) {
      console.log(
        `❌ API submission failed during individual reading upload: ${error}`,
      );
      // NO CACHING - throw error immediately
      throw error;
    }
  }

  /**
   * PPG API submission method - COMMENTED OUT as requested
   */
  /*
  public async submitPpgReadings({
    readings,
    user,
    deviceId,
  }: {
    readings: PpgReading[];
    user: User;
    deviceId: string;
  }): Promise<void> {
    // PPG API submission commented out as per requirements
    if (readings.length === 0) {
      throw new Error('No PPG readings to submit');
    }

    if (!UserUtils.hasValidId(user)) {
      throw new Error('User must have valid barcodeId or phoneNumber');
    }

    const payload = {
      ppg_data: readings.map((r) => this.ppgReadingToJson(r)),
      batch_id: Date.now(),
      user_id: UserUtils.getUserId(user),
      device_id: deviceId,
    };

    try {
      const response = await this.makeRequest('/ppg-data', 'POST', payload);
      
      if (response.status === 200 || response.status === 201) {
        console.log(`✅ PPG readings submitted successfully: ${readings.length} readings`);
      } else {
        throw new Error(`Server returned ${response.status}: ${response.statusText}`);
      }
    } catch (error) {
      console.log(`❌ PPG API submission failed: ${error}`);
      throw error;
    }
  }
  */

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
   * Convert PpgReading to JSON format matching Flutter implementation
   */
  private ppgReadingToJson(reading: PpgReading): any {
    return {
      position: reading.position,
      values: reading.values,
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
