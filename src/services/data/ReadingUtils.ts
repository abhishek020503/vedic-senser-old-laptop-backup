// src/services/data/ReadingUtils.ts - BUSINESS LOGIC

import {
  NaadiReading,
  PpgReading,
  ReadingSummary,
  Position,
} from '../../types/Readings';

/**
 * Reading utility service for data processing and calculations
 * Matches Flutter ReadingSummary.fromReadings functionality
 */
export class ReadingUtils {
  static readonly TARGET_READINGS_PER_POSITION = 30;
  static readonly POSITIONS: Position[] = ['vat', 'pit', 'kaf'];

  /**
   * Create summary from readings (matching Flutter implementation)
   */
  static createSummaryFromReadings(
    allReadings: Record<Position, NaadiReading[]>,
  ): ReadingSummary {
    const vatReadings = allReadings.vat || [];
    const pitReadings = allReadings.pit || [];
    const kafReadings = allReadings.kaf || [];

    const vatAvg =
      vatReadings.length > 0
        ? vatReadings.reduce((sum, r) => sum + r.amount, 0) / vatReadings.length
        : 0.0;

    const pitAvg =
      pitReadings.length > 0
        ? pitReadings.reduce((sum, r) => sum + r.amount, 0) / pitReadings.length
        : 0.0;

    const kafAvg =
      kafReadings.length > 0
        ? kafReadings.reduce((sum, r) => sum + r.amount, 0) / kafReadings.length
        : 0.0;

    const totalCount =
      vatReadings.length + pitReadings.length + kafReadings.length;

    return {
      vatAverage: parseFloat(vatAvg.toFixed(2)),
      pitAverage: parseFloat(pitAvg.toFixed(2)),
      kafAverage: parseFloat(kafAvg.toFixed(2)),
      totalReadings: totalCount,
      completedAt: new Date().toISOString(),
    };
  }

  /**
   * Check if all positions have target readings
   */
  static isAllPositionsComplete(
    readings: Record<Position, NaadiReading[]>,
    targetPerPosition: number = ReadingUtils.TARGET_READINGS_PER_POSITION,
  ): boolean {
    return ReadingUtils.POSITIONS.every(
      position => readings[position]?.length >= targetPerPosition,
    );
  }

  /**
   * Get total reading count across all positions
   */
  static getTotalReadings(readings: Record<Position, NaadiReading[]>): number {
    return ReadingUtils.POSITIONS.reduce(
      (total, position) => total + (readings[position]?.length || 0),
      0,
    );
  }

  /**
   * Get reading count for specific position
   */
  static getCurrentPositionCount(
    readings: Record<Position, NaadiReading[]>,
    position: Position,
  ): number {
    return readings[position]?.length || 0;
  }

  /**
   * Validate Naadi reading structure
   */
  static validateNaadiReading(reading: any): reading is NaadiReading {
    return (
      typeof reading === 'object' &&
      reading !== null &&
      ReadingUtils.POSITIONS.includes(reading.metricName) &&
      typeof reading.amount === 'number' &&
      typeof reading.timestamp === 'number' &&
      typeof reading.pressure === 'number' &&
      !isNaN(reading.amount) &&
      !isNaN(reading.pressure) &&
      reading.timestamp > 0
    );
  }

  /**
   * Validate PPG reading structure
   */
  static validatePpgReading(reading: any): reading is PpgReading {
    return (
      typeof reading === 'object' &&
      reading !== null &&
      ReadingUtils.POSITIONS.includes(reading.position) &&
      Array.isArray(reading.values) &&
      reading.values.length > 0 &&
      reading.values.every((v: any) => typeof v === 'number' && !isNaN(v)) &&
      typeof reading.timestamp === 'number' &&
      reading.timestamp > 0
    );
  }

  /**
   * Format reading for display
   */
  static formatReadingForDisplay(reading: NaadiReading): string {
    const date = new Date(reading.timestamp);
    return `${reading.metricName.toUpperCase()}: ${reading.amount.toFixed(
      2,
    )} (Pressure: ${reading.pressure.toFixed(
      2,
    )}) at ${date.toLocaleTimeString()}`;
  }

  /**
   * Get comprehensive statistics for a position
   */
  static getPositionStats(readings: NaadiReading[]): {
    count: number;
    average: number;
    min: number;
    max: number;
    minPressure: number;
    maxPressure: number;
    avgPressure: number;
  } {
    if (readings.length === 0) {
      return {
        count: 0,
        average: 0,
        min: 0,
        max: 0,
        minPressure: 0,
        maxPressure: 0,
        avgPressure: 0,
      };
    }

    const amounts = readings.map(r => r.amount);
    const pressures = readings.map(r => r.pressure);

    return {
      count: readings.length,
      average: parseFloat(
        (amounts.reduce((sum, v) => sum + v, 0) / amounts.length).toFixed(2),
      ),
      min: Math.min(...amounts),
      max: Math.max(...amounts),
      minPressure: Math.min(...pressures),
      maxPressure: Math.max(...pressures),
      avgPressure: parseFloat(
        (pressures.reduce((sum, v) => sum + v, 0) / pressures.length).toFixed(
          2,
        ),
      ),
    };
  }

  /**
   * Check if position has enough readings
   */
  static isPositionComplete(
    readings: NaadiReading[],
    targetCount: number = ReadingUtils.TARGET_READINGS_PER_POSITION,
  ): boolean {
    return readings.length >= targetCount;
  }

  /**
   * Get progress percentage for a position
   */
  static getPositionProgress(
    readings: NaadiReading[],
    targetCount: number = ReadingUtils.TARGET_READINGS_PER_POSITION,
  ): number {
    return Math.min((readings.length / targetCount) * 100, 100);
  }

  /**
   * Get next position in sequence
   */
  static getNextPosition(currentPosition: Position): Position | null {
    const currentIndex = ReadingUtils.POSITIONS.indexOf(currentPosition);
    if (currentIndex < ReadingUtils.POSITIONS.length - 1) {
      return ReadingUtils.POSITIONS[currentIndex + 1];
    }
    return null; // Already at last position
  }

  /**
   * Get previous position in sequence
   */
  static getPreviousPosition(currentPosition: Position): Position | null {
    const currentIndex = ReadingUtils.POSITIONS.indexOf(currentPosition);
    if (currentIndex > 0) {
      return ReadingUtils.POSITIONS[currentIndex - 1];
    }
    return null; // Already at first position
  }

  /**
   * Check if position is first in sequence
   */
  static isFirstPosition(position: Position): boolean {
    return position === ReadingUtils.POSITIONS[0];
  }

  /**
   * Check if position is last in sequence
   */
  static isLastPosition(position: Position): boolean {
    return (
      position === ReadingUtils.POSITIONS[ReadingUtils.POSITIONS.length - 1]
    );
  }

  /**
   * Prepare data for export (Excel/API)
   */
  static prepareExportData(
    naadiReadings: Record<Position, NaadiReading[]>,
    ppgReadings: Record<Position, PpgReading[]>,
  ) {
    const totalPpgDataPoints = ReadingUtils.POSITIONS.reduce(
      (total, position) => {
        const readings = ppgReadings[position] || [];
        return (
          total +
          readings.reduce((sum, reading) => sum + reading.values.length, 0)
        );
      },
      0,
    );

    return {
      naadi: {
        vat: naadiReadings.vat,
        pit: naadiReadings.pit,
        kaf: naadiReadings.kaf,
        total: ReadingUtils.getTotalReadings(naadiReadings),
      },
      ppg: {
        vat: ppgReadings.vat,
        pit: ppgReadings.pit,
        kaf: ppgReadings.kaf,
        totalReadings: ReadingUtils.POSITIONS.reduce(
          (total, position) => total + (ppgReadings[position]?.length || 0),
          0,
        ),
        totalDataPoints: totalPpgDataPoints,
      },
      summary: ReadingUtils.createSummaryFromReadings(naadiReadings),
      sessionComplete: ReadingUtils.isAllPositionsComplete(naadiReadings),
    };
  }

  /**
   * Filter readings by time range
   */
  static filterReadingsByTimeRange(
    readings: NaadiReading[],
    startTime: number,
    endTime: number,
  ): NaadiReading[] {
    return readings.filter(
      reading => reading.timestamp >= startTime && reading.timestamp <= endTime,
    );
  }

  /**
   * Sort readings by timestamp
   */
  static sortReadingsByTimestamp(readings: NaadiReading[]): NaadiReading[] {
    return [...readings].sort((a, b) => a.timestamp - b.timestamp);
  }
}
