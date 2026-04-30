// src/utils/excelHelper.ts - Excel export helper functions and column mappings

import { User } from '../types/User';
import { NaadiReading, PpgReading, Position } from '../types/Readings';
import { ReadingUtils } from '../services/data/ReadingUtils';

// 🎯 EXCEL COLUMN MAPPING - Update this to change Excel structure easily
export const EXCEL_COLUMN_MAPPING = {
  // User Details Sheet
  userDetails: {
    title: 'VedicSensor Reading Session',
    columns: {
      exportDate: 'Export Date',
      sessionStatus: 'Session Status',
      userName: 'Name',
      userId: 'ID',
      userUserId: 'User ID',
    },
    sections: {
      userInfo: 'USER INFORMATION',
      naadiSummary: 'NAADI SUMMARY',
      ppgSummary: 'PPG SUMMARY',
    },
    naadiMetrics: {
      totalReadings: 'Total Readings',
      completedPositions: 'Completed Positions',
      positionCount: (pos: string) => `${pos.toUpperCase()} Count`,
      positionAverage: (pos: string) => `${pos.toUpperCase()} Average`,
      positionMin: (pos: string) => `${pos.toUpperCase()} Min`,
      positionMax: (pos: string) => `${pos.toUpperCase()} Max`,
      positionAvgPressure: (pos: string) => `${pos.toUpperCase()} Avg Pressure`,
      positionMinPressure: (pos: string) => `${pos.toUpperCase()} Min Pressure`,
      positionMaxPressure: (pos: string) => `${pos.toUpperCase()} Max Pressure`,
    },
    ppgMetrics: {
      totalReadings: 'Total Readings',
      totalDataPoints: 'Total Data Points',
      positionReadings: (pos: string) => `${pos.toUpperCase()} PPG Readings`,
      positionDataPoints: (pos: string) => `${pos.toUpperCase()} PPG Data Points`,
    },
  },

  // Naadi Readings Sheet
  naadiReadings: {
    sheetName: 'Naadi Readings',
    headers: [
      'Position',
      'Reading #',
      'Amount',
      'Pressure',
      'Timestamp',
      'Date Time',
    ],
    columnKeys: {
      position: 'Position',
      readingNumber: 'Reading #',
      amount: 'Amount',
      pressure: 'Pressure',
      timestamp: 'Timestamp',
      dateTime: 'Date Time',
    },
  },

  // PPG Readings Sheet
  ppgReadings: {
    sheetName: 'PPG Readings',
    headers: [
      'Reading #',
      'Vat_red',
      'Vat_ir',
      'Pit_red',
      'Pit_ir',
      'Kaf_red',
      'Kaf_ir',
      'Timestamp',
      'Date Time',
    ],
    columnKeys: {
      readingNumber: 'Reading #',
      vatRed: 'Vat_red',
      vatIr: 'Vat_ir',
      pitRed: 'Pit_red',
      pitIr: 'Pit_ir',
      kafRed: 'Kaf_red',
      kafIr: 'Kaf_ir',
      timestamp: 'Timestamp',
      dateTime: 'Date Time',
    },
  },
} as const;

// 🎯 DATA ANALYSIS TYPES
export interface DataAnalysis {
  isEmpty: boolean;
  hasNaadiData: boolean;
  hasPpgData: boolean;
  naadiPositions: Position[];
  ppgPositions: Position[];
  naadiCounts: Record<Position, number>;
  ppgCounts: Record<Position, number>;
  totalNaadi: number;
  totalPpg: number;
  sessionStatus: 'empty' | 'single' | 'partial' | 'complete';
  completedPositions: Position[];
  activePositions: Position[];
}

/**
 * Analyze what data is available across all positions
 */
export function analyzeDataAvailability(
  naadiReadings: Record<Position, NaadiReading[]>,
  ppgReadings: Record<Position, PpgReading[]>,
): DataAnalysis {
  const positions: Position[] = ['vat', 'pit', 'kaf'];

  // Analyze Naadi data
  const naadiPositions = positions.filter(
    pos => naadiReadings[pos].length > 0,
  );
  const naadiCounts = positions.reduce((acc, pos) => {
    acc[pos] = naadiReadings[pos].length;
    return acc;
  }, {} as Record<Position, number>);

  // Analyze PPG data
  const ppgPositions = positions.filter(pos => ppgReadings[pos].length > 0);
  const ppgCounts = positions.reduce((acc, pos) => {
    acc[pos] = ppgReadings[pos].length;
    return acc;
  }, {} as Record<Position, number>);

  const totalNaadi = ReadingUtils.getTotalReadings(naadiReadings);
  const totalPpg = Object.values(ppgReadings).reduce(
    (sum, readings) => sum + readings.length,
    0,
  );

  // Determine session status
  let sessionStatus: 'empty' | 'single' | 'partial' | 'complete';
  if (totalNaadi === 0 && totalPpg === 0) {
    sessionStatus = 'empty';
  } else if (naadiPositions.length === 1 && ppgPositions.length <= 1) {
    sessionStatus = 'single';
  } else if (
    naadiPositions.length < 3 ||
    !ReadingUtils.isAllPositionsComplete(naadiReadings)
  ) {
    sessionStatus = 'partial';
  } else {
    sessionStatus = 'complete';
  }

  return {
    isEmpty: totalNaadi === 0 && totalPpg === 0,
    hasNaadiData: totalNaadi > 0,
    hasPpgData: totalPpg > 0,
    naadiPositions,
    ppgPositions,
    naadiCounts,
    ppgCounts,
    totalNaadi,
    totalPpg,
    sessionStatus,
    completedPositions: naadiPositions.filter(pos => naadiCounts[pos] >= 30),
    activePositions: [...new Set([...naadiPositions, ...ppgPositions])],
  };
}

/**
 * Create dynamic user details sheet based on available data
 */
export function createDynamicUserDetailsSheet(
  user: User,
  naadiReadings: Record<Position, NaadiReading[]>,
  ppgReadings: Record<Position, PpgReading[]>,
  analysis: DataAnalysis,
) {
  const summary = analysis.hasNaadiData
    ? ReadingUtils.createSummaryFromReadings(naadiReadings)
    : null;

  return {
    title: EXCEL_COLUMN_MAPPING.userDetails.title,
    sessionStatus: analysis.sessionStatus,
    exportDate: new Date().toISOString(),
    dataAvailability: {
      naadiPositions: analysis.naadiPositions,
      ppgPositions: analysis.ppgPositions,
      activePositions: analysis.activePositions,
    },
    user: {
      name: user.name,
      id: user.barcodeId || user.phoneNumber || 'unknown',
      userId: `${user.barcodeId || user.phoneNumber}@madmachines.in`,
    },
    naadiSummary: analysis.hasNaadiData
      ? {
          availablePositions: analysis.naadiPositions,
          data: analysis.naadiPositions.reduce((acc, pos) => {
            const readings = naadiReadings[pos];
            const average =
              readings.length > 0
                ? readings.reduce((sum, r) => sum + r.amount, 0) /
                  readings.length
                : 0;
            const stats = ReadingUtils.getPositionStats(readings);

            acc[pos] = {
              count: readings.length,
              average: parseFloat(average.toFixed(2)),
              complete: readings.length >= 30,
              stats: {
                min: stats.min,
                max: stats.max,
                avgPressure: stats.avgPressure,
                minPressure: stats.minPressure,
                maxPressure: stats.maxPressure,
              },
            };
            return acc;
          }, {} as Record<Position, any>),
          totalReadings: analysis.totalNaadi,
          completedPositions: analysis.completedPositions,
        }
      : null,
    ppgSummary: analysis.hasPpgData
      ? {
          availablePositions: analysis.ppgPositions,
          data: analysis.ppgPositions.reduce((acc, pos) => {
            const readings = ppgReadings[pos];
            // Each PPG reading has 2 values (red, ir) for its position
            const totalDataPoints = readings.length * 2;

            acc[pos] = {
              readingCount: readings.length,
              dataPoints: totalDataPoints,
            };
            return acc;
          }, {} as Record<Position, any>),
          totalReadings: analysis.totalPpg,
          totalDataPoints: analysis.totalPpg * 2, // Each reading has 2 values (red, ir)
        }
      : null,
  };
}

/**
 * Create dynamic Naadi sheet - only for positions with data
 */
export function createDynamicNaadiSheet(
  naadiReadings: Record<Position, NaadiReading[]>,
  availablePositions: Position[],
) {
  const allReadings: Array<
    NaadiReading & { readingNumber: number; position: Position }
  > = [];

  // Only process positions that have data
  availablePositions.forEach(position => {
    naadiReadings[position].forEach((reading, index) => {
      allReadings.push({
        ...reading,
        position,
        readingNumber: index + 1,
      });
    });
  });

  // Sort by timestamp for chronological order
  allReadings.sort((a, b) => a.timestamp - b.timestamp);

  return {
    title: `Naadi Readings (${availablePositions.length} position${
      availablePositions.length > 1 ? 's' : ''
    })`,
    availablePositions,
    headers: EXCEL_COLUMN_MAPPING.naadiReadings.headers,
    data: allReadings.map(reading => [
      reading.position.toUpperCase(),
      reading.readingNumber,
      reading.amount.toFixed(2),
      reading.pressure.toFixed(2),
      reading.timestamp,
      new Date(reading.timestamp).toLocaleString(),
    ]),
    summary: {
      totalReadings: allReadings.length,
      positionBreakdown: availablePositions.reduce((acc, pos) => {
        acc[pos] = naadiReadings[pos].length;
        return acc;
      }, {} as Record<Position, number>),
    },
  };
}

/**
 * Create dynamic PPG sheet - only for positions with data
 * Updated to use red/ir structure instead of values array
 */
export function createDynamicPpgSheet(
  ppgReadings: Record<Position, PpgReading[]>,
  availablePositions: Position[],
) {
  // Collect all readings from all positions
  const allReadings: PpgReading[] = [];

  // Only process positions that have data
  availablePositions.forEach(position => {
    ppgReadings[position].forEach((reading) => {
      allReadings.push(reading);
    });
  });

  // Sort by timestamp for chronological order
  allReadings.sort((a, b) => a.timestamp - b.timestamp);

  return {
    title: `PPG Readings (${availablePositions.length} position${
      availablePositions.length > 1 ? 's' : ''
    })`,
    availablePositions,
    headers: EXCEL_COLUMN_MAPPING.ppgReadings.headers,
      data: allReadings.map((reading, index) => [
        index + 1, // Reading #
        reading.position === 'vat' ? Number(reading.red) : '',   // Vat_red
        reading.position === 'vat' ? Number(reading.ir) : '',    // Vat_ir
        reading.position === 'pit' ? Number(reading.red) : '',   // Pit_red
        reading.position === 'pit' ? Number(reading.ir) : '',    // Pit_ir
        reading.position === 'kaf' ? Number(reading.red) : '',   // Kaf_red
        reading.position === 'kaf' ? Number(reading.ir) : '',    // Kaf_ir
        reading.timestamp,
        new Date(reading.timestamp).toLocaleString(),
      ]),
    summary: {
      totalReadings: allReadings.length,
      totalDataPoints: allReadings.length * 2, // Each reading has 2 values (red, ir)
      positionBreakdown: availablePositions.reduce((acc, pos) => {
        acc[pos] = {
          readings: ppgReadings[pos].length,
          dataPoints: ppgReadings[pos].length * 2, // Each reading has 2 values (red, ir)
        };
        return acc;
      }, {} as Record<Position, any>),
    },
  };
}

/**
 * Generate dynamic filename based on available data
 */
export function generateDynamicFileName(
  user: User,
  analysis: DataAnalysis,
  currentPosition?: Position,
): string {
  const userName = user.name.replace(/\s+/g, '_');
  const timestamp = Date.now();

  // Build dynamic suffix based on data availability
  let suffix = '';

  switch (analysis.sessionStatus) {
    case 'single':
      const singlePos =
        analysis.activePositions[0]?.toUpperCase() || 'UNKNOWN';
      suffix = `_${singlePos}_ONLY`;
      break;
    case 'partial':
      const positions = analysis.activePositions
        .map(p => p.toUpperCase())
        .join('_');
      suffix = `_PARTIAL_${positions}`;
      break;
    case 'complete':
      suffix = '_COMPLETE_SESSION';
      break;
    default:
      suffix = '_EXPORT';
  }

  // Add current position if provided and different from data
  if (currentPosition && !suffix.includes(currentPosition.toUpperCase())) {
    suffix += `_AT_${currentPosition.toUpperCase()}`;
  }

  return `VedicSensor_${userName}_${timestamp}${suffix}.xlsx`;
}

/**
 * Check if there's data to export
 */
export function hasDataToExport(
  naadiReadings: Record<Position, NaadiReading[]>,
  ppgReadings: Record<Position, PpgReading[]>,
): boolean {
  const analysis = analyzeDataAvailability(naadiReadings, ppgReadings);
  return !analysis.isEmpty;
}

/**
 * Get dynamic export status with detailed information
 */
export function getExportStatus(
  naadiReadings: Record<Position, NaadiReading[]>,
  currentPosition: Position,
): {
  canExport: boolean;
  currentPositionCount: number;
  totalCount: number;
  isComplete: boolean;
  statusText: string;
  detailedStatus: string;
} {
  const analysis = analyzeDataAvailability(naadiReadings, {
    vat: [],
    pit: [],
    kaf: [],
  });

  const currentCount = naadiReadings[currentPosition].length;
  const totalCount = analysis.totalNaadi;
  const isComplete = analysis.sessionStatus === 'complete';
  const canExport = !analysis.isEmpty;

  let statusText = '';
  let detailedStatus = '';

  if (analysis.isEmpty) {
    statusText = 'No data to export';
    detailedStatus = 'Start capturing readings to enable export';
  } else {
    const activePos = analysis.activePositions
      .map(p => p.toUpperCase())
      .join(', ');

    switch (analysis.sessionStatus) {
      case 'single':
        statusText = `Export ${activePos} data (${totalCount} readings)`;
        detailedStatus = `Single position captured: ${activePos}`;
        break;
      case 'partial':
        statusText = `Export partial session (${totalCount}/90 readings)`;
        detailedStatus = `Positions with data: ${activePos}`;
        break;
      case 'complete':
        statusText = 'Export complete session (90 readings)';
        detailedStatus = 'All positions complete: VAT, PIT, KAF';
        break;
    }
  }

  return {
    canExport,
    currentPositionCount: currentCount,
    totalCount,
    isComplete,
    statusText,
    detailedStatus,
  };
}

/**
 * Get summary of what will be exported
 */
export function getExportPreview(
  naadiReadings: Record<Position, NaadiReading[]>,
  ppgReadings: Record<Position, PpgReading[]>,
): string {
  const analysis = analyzeDataAvailability(naadiReadings, ppgReadings);

  if (analysis.isEmpty) {
    return 'No data available for export';
  }

  const parts: string[] = [];

  if (analysis.hasNaadiData) {
    const posStr = analysis.naadiPositions
      .map(p => p.toUpperCase())
      .join(', ');
    parts.push(`Naadi: ${analysis.totalNaadi} readings (${posStr})`);
  }

  if (analysis.hasPpgData) {
    const posStr = analysis.ppgPositions.map(p => p.toUpperCase()).join(', ');
    parts.push(`PPG: ${analysis.totalPpg} readings (${posStr})`);
  }

  return parts.join('\n');
}

