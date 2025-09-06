// src/services/export/ExcelExportService.ts

import { User } from '../../types/User';
import { NaadiReading, PpgReading, Position } from '../../types/Readings';
import { ReadingUtils } from '../data/ReadingUtils';

import ExcelJS from 'exceljs'; // Add this import for ExcelJS
import RNFS from 'react-native-fs'; // Add this import for RNFS
import Share from 'react-native-share';
import { Buffer } from 'buffer'; // Add this import for Buffer
import { Platform, PermissionsAndroid } from 'react-native';
import { PERMISSIONS, request, RESULTS, check } from 'react-native-permissions';

// Mock Excel service - You'll need to install: npm install xlsx react-native-fs react-native-share
export class ExcelExportService {
  private static async requestStoragePermission(): Promise<boolean> {
    if (Platform.OS !== 'android') {
      return true; // iOS doesn't need explicit storage permissions for Downloads
    }

    try {
      // For Android 13+ (API 33+), we don't need WRITE_EXTERNAL_STORAGE
      if (Platform.Version >= 33) {
        return true;
      }

      // Check if permission is already granted
      const writePermission = await check(
        PERMISSIONS.ANDROID.WRITE_EXTERNAL_STORAGE,
      );
      const readPermission = await check(
        PERMISSIONS.ANDROID.READ_EXTERNAL_STORAGE,
      );

      if (
        writePermission === RESULTS.GRANTED &&
        readPermission === RESULTS.GRANTED
      ) {
        return true;
      }

      // Request permissions
      const writeResult = await request(
        PERMISSIONS.ANDROID.WRITE_EXTERNAL_STORAGE,
      );
      const readResult = await request(
        PERMISSIONS.ANDROID.READ_EXTERNAL_STORAGE,
      );

      return writeResult === RESULTS.GRANTED && readResult === RESULTS.GRANTED;
    } catch (error) {
      console.error('Storage permission error:', error);
      return false;
    }
  }

  /**
   * Export current data to Excel - dynamically handles any combination of positions
   */
  static async exportToExcel(
    naadiReadings: Record<Position, NaadiReading[]>,
    ppgReadings: Record<Position, PpgReading[]>,
    user: User,
    currentPosition?: Position,
  ): Promise<string> {
    try {
      console.log('Starting dynamic Excel export...');

      // Request storage permissions first
      const hasPermission = await this.requestStoragePermission();
      if (!hasPermission) {
        throw new Error(
          'Storage permission denied. Cannot save Excel file to Downloads.',
        );
      }

      // Analyze available data
      const dataAnalysis = this.analyzeDataAvailability(
        naadiReadings,
        ppgReadings,
      );

      if (dataAnalysis.isEmpty) {
        throw new Error('No data available for export');
      }

      console.log('Export analysis:', dataAnalysis);

      // Create dynamic Excel structure based on available data
      const excelData = {
        userDetails: this.createDynamicUserDetailsSheet(
          user,
          naadiReadings,
          ppgReadings,
          dataAnalysis,
        ),
        naadiData: dataAnalysis.hasNaadiData
          ? this.createDynamicNaadiSheet(
              naadiReadings,
              dataAnalysis.naadiPositions,
            )
          : null,
        ppgData: dataAnalysis.hasPpgData
          ? this.createDynamicPpgSheet(ppgReadings, dataAnalysis.ppgPositions)
          : null,
      };

      // Generate dynamic filename
      const fileName = this.generateDynamicFileName(
        user,
        dataAnalysis,
        currentPosition,
      );

      console.log(`Dynamic Excel export completed: ${fileName}`);
      console.log(
        `Sheets created: User Details${
          excelData.naadiData ? ', Naadi Readings' : ''
        }${excelData.ppgData ? ', PPG Readings' : ''}`,
      );

      // Generate Excel File
      const filePath = await this.generateExcelFile(
        fileName,
        excelData,
        dataAnalysis,
      );

      // Share Excel File
      await this.shareExcelFile(filePath);

      return fileName;
    } catch (error) {
      console.error('Excel export failed:', error);
      throw new Error(`Excel export failed: ${error}`);
    }
  }

  // 🔹 Function 1: Generate Excel File
  private static async generateExcelFile(
    fileName: string,
    excelData: any,
    dataAnalysis: any,
  ): Promise<string> {
    const workbook = new ExcelJS.Workbook();

    // --- User Details Sheet ---
    const userDetailsSheet = workbook.addWorksheet('User Details');

    // Add title and basic info
    userDetailsSheet.addRow(['VedicSensor Reading Session']);
    userDetailsSheet.addRow(['Export Date', new Date().toISOString()]);
    userDetailsSheet.addRow(['Session Status', dataAnalysis.sessionStatus]);
    userDetailsSheet.addRow([]);

    // Add user info
    userDetailsSheet.addRow(['USER INFORMATION']);
    userDetailsSheet.addRow(['Name', excelData.userDetails.user.name]);
    userDetailsSheet.addRow([
      'Intensity',
      excelData.userDetails.user.intensity,
    ]);
    userDetailsSheet.addRow(['ID', excelData.userDetails.user.id]);
    userDetailsSheet.addRow(['User ID', excelData.userDetails.user.userId]);
    userDetailsSheet.addRow([]);

    // Add Naadi summary if available
    if (excelData.userDetails.naadiSummary) {
      userDetailsSheet.addRow(['NAADI SUMMARY']);
      userDetailsSheet.addRow([
        'Total Readings',
        excelData.userDetails.naadiSummary.totalReadings,
      ]);
      userDetailsSheet.addRow([
        'Completed Positions',
        excelData.userDetails.naadiSummary.completedPositions.join(', '),
      ]);
      userDetailsSheet.addRow([]);

      // Add position-specific data
      Object.entries(excelData.userDetails.naadiSummary.data).forEach(
        ([pos, data]: [string, any]) => {
          userDetailsSheet.addRow([`${pos.toUpperCase()} Count`, data.count]);
          userDetailsSheet.addRow([
            `${pos.toUpperCase()} Average`,
            data.average,
          ]);
          userDetailsSheet.addRow([`${pos.toUpperCase()} Min`, data.stats.min]);
          userDetailsSheet.addRow([`${pos.toUpperCase()} Max`, data.stats.max]);
          userDetailsSheet.addRow([
            `${pos.toUpperCase()} Avg Pressure`,
            data.stats.avgPressure,
          ]);
          userDetailsSheet.addRow([
            `${pos.toUpperCase()} Min Pressure`,
            data.stats.minPressure,
          ]);
          userDetailsSheet.addRow([
            `${pos.toUpperCase()} Max Pressure`,
            data.stats.maxPressure,
          ]);
        },
      );
      userDetailsSheet.addRow([]);
    }

    // Add PPG summary if available
    if (excelData.userDetails.ppgSummary) {
      userDetailsSheet.addRow(['PPG SUMMARY']);
      userDetailsSheet.addRow([
        'Total Readings',
        excelData.userDetails.ppgSummary.totalReadings,
      ]);
      userDetailsSheet.addRow([
        'Total Data Points',
        excelData.userDetails.ppgSummary.totalDataPoints,
      ]);
      userDetailsSheet.addRow([]);

      // Add position-specific PPG data
      Object.entries(excelData.userDetails.ppgSummary.data).forEach(
        ([pos, data]: [string, any]) => {
          userDetailsSheet.addRow([
            `${pos.toUpperCase()} PPG Readings`,
            data.readingCount,
          ]);
          userDetailsSheet.addRow([
            `${pos.toUpperCase()} PPG Data Points`,
            data.dataPoints,
          ]);
        },
      );
      userDetailsSheet.addRow([]);
    }

    // --- Naadi Sheet ---
    if (dataAnalysis.hasNaadiData && excelData.naadiData) {
      const naadiSheet = workbook.addWorksheet('Naadi Readings');

      // Add headers
      naadiSheet.addRow(excelData.naadiData.headers);

      // Add data rows
      excelData.naadiData.data.forEach((row: any) => {
        naadiSheet.addRow(row);
      });

      console.log(`Added ${excelData.naadiData.data.length} Naadi data rows`);
    }

    // --- PPG Sheet ---
    if (dataAnalysis.hasPpgData && excelData.ppgData) {
      const ppgSheet = workbook.addWorksheet('PPG Readings');

      // Add headers
      ppgSheet.addRow(excelData.ppgData.headers);

      // Add data rows
      excelData.ppgData.data.forEach((row: any) => {
        ppgSheet.addRow(row);
      });

      console.log(`Added ${excelData.ppgData.data.length} PPG data rows`);
    }

    // Determine file save location
    let documentsPath: string;

    if (Platform.OS === 'android') {
      // Use public Downloads directory that other apps can access
      documentsPath = RNFS.DownloadDirectoryPath;
    } else {
      // For iOS, use Documents directory
      documentsPath = RNFS.DocumentDirectoryPath;
    }

    // Create full file path without double .xlsx extension
    const baseFileName = fileName.endsWith('.xlsx')
      ? fileName.replace('.xlsx', '')
      : fileName;
    const fullFileName = `${baseFileName}.xlsx`;
    const filePath = `${documentsPath}/${fullFileName}`;

    console.log('Saving Excel file to:', filePath);

    try {
      // Generate the Excel buffer
      const buffer = await workbook.xlsx.writeBuffer();

      // Convert buffer to base64 and write file
      const base64Data = Buffer.from(buffer).toString('base64');
      await RNFS.writeFile(filePath, base64Data, 'base64');

      // Verify the file was created successfully
      const fileExists = await RNFS.exists(filePath);
      if (!fileExists) {
        throw new Error('File was not created successfully');
      }

      // Get file statistics for verification
      const fileStats = await RNFS.stat(filePath);
      console.log('Excel file created successfully:');
      console.log('  Path:', filePath);
      console.log('  Size:', fileStats.size, 'bytes');
      console.log('  Created:', new Date(fileStats.ctime).toISOString());

      return filePath;
    } catch (error) {
      console.error('Error creating Excel file:', error);

      // Type guard for error handling
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      // Provide more specific error information
      if (errorMessage.includes('Permission denied')) {
        throw new Error(
          'Permission denied - cannot write to Downloads folder. Check storage permissions.',
        );
      } else if (errorMessage.includes('No space left')) {
        throw new Error('Insufficient storage space to create Excel file.');
      } else {
        throw new Error(`Failed to create Excel file: ${errorMessage}`);
      }
    }
  }

  // 🔹 Function 2: Share Excel File
  private static async shareExcelFile(filePath: string): Promise<void> {
    if (!filePath) {
      throw new Error('File path is null or undefined');
    }

    // Verify file exists
    const fileExists = await RNFS.exists(filePath);
    if (!fileExists) {
      throw new Error(`File does not exist at path: ${filePath}`);
    }

    console.log('Sharing file from path:', filePath);

    try {
      const shareOptions = {
        title: 'Share VedicSensor Excel Report',
        url: `file://${filePath}`, // Keep the file:// prefix for Android
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename: 'VedicSensor_Data.xlsx', // Add explicit filename
        failOnCancel: false,
        showAppsToView: true, // Show apps that can open the file
      };

      await Share.open(shareOptions);
    } catch (error: any) {
      console.error('Primary share failed:', error);

      // Fallback approach - try sharing as attachment
      try {
        await Share.open({
          url: `file://${filePath}`,
          type: 'application/octet-stream', // Generic binary type
          filename: 'VedicSensor_Data.xlsx',
          failOnCancel: false,
        });
      } catch (fallbackError: any) {
        console.error('Fallback share failed:', fallbackError);
        throw new Error(
          `Failed to share file: ${fallbackError?.message || fallbackError}`,
        );
      }
    }
  }

  //   private static async shareExcelFile(filePath: string): Promise<void> {
  //   if (!filePath) {
  //     throw new Error('File path is null or undefined');
  //   }

  //   const fileExists = await RNFS.exists(filePath);
  //   if (!fileExists) {
  //     throw new Error(`File does not exist at path: ${filePath}`);
  //   }

  //   console.log('Sharing file from path:', filePath);

  //   try {
  //     // Method 1: Share with proper MIME type
  //     const result = await Share.open({
  //       url: `file://${filePath}`,
  //       type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  //     });

  //     console.log('Share result:', result);
  //   } catch (error: any) {
  //     console.error('Share error:', error);

  //     // Method 2: Try with generic binary type
  //     try {
  //       await Share.open({
  //         url: `file://${filePath}`,
  //         type: 'application/octet-stream',
  //       });
  //     } catch (error2: any) {
  //       // Method 3: Try without explicit type
  //       await Share.open({
  //         url: `file://${filePath}`,
  //       });
  //     }
  //   }
  // }

  /**
   * Analyze what data is available across all positions
   */
  private static analyzeDataAvailability(
    naadiReadings: Record<Position, NaadiReading[]>,
    ppgReadings: Record<Position, PpgReading[]>,
  ) {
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
  private static createDynamicUserDetailsSheet(
    user: User,
    naadiReadings: Record<Position, NaadiReading[]>,
    ppgReadings: Record<Position, PpgReading[]>,
    analysis: ReturnType<typeof ExcelExportService.analyzeDataAvailability>,
  ) {
    const summary = analysis.hasNaadiData
      ? ReadingUtils.createSummaryFromReadings(naadiReadings)
      : null;

    return {
      title: 'VedicSensor Reading Session',
      sessionStatus: analysis.sessionStatus,
      exportDate: new Date().toISOString(),
      dataAvailability: {
        naadiPositions: analysis.naadiPositions,
        ppgPositions: analysis.ppgPositions,
        activePositions: analysis.activePositions,
      },
      user: {
        name: user.name,
        intensity: user.intensity,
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
              const totalDataPoints = readings.reduce(
                (sum, r) => sum + r.values.length,
                0,
              );

              acc[pos] = {
                readingCount: readings.length,
                dataPoints: totalDataPoints,
              };
              return acc;
            }, {} as Record<Position, any>),
            totalReadings: analysis.totalPpg,
            totalDataPoints: Object.values(ppgReadings).reduce(
              (sum, readings) =>
                sum + readings.reduce((s, r) => s + r.values.length, 0),
              0,
            ),
          }
        : null,
    };
  }

  /**
   * Create dynamic Naadi sheet - only for positions with data
   */
  private static createDynamicNaadiSheet(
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
      headers: [
        'Position',
        'Reading #',
        'Amount',
        'Pressure',
        'Timestamp',
        'Date Time',
      ],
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
   */
  private static createDynamicPpgSheet(
    ppgReadings: Record<Position, PpgReading[]>,
    availablePositions: Position[],
  ) {
    const allDataPoints: Array<{
      position: Position;
      readingNumber: number;
      valueIndex: number;
      value: number;
      timestamp: number;
    }> = [];

    // Only process positions that have data
    availablePositions.forEach(position => {
      ppgReadings[position].forEach((reading, readingIndex) => {
        reading.values.forEach((value, valueIndex) => {
          allDataPoints.push({
            position,
            readingNumber: readingIndex + 1,
            valueIndex: valueIndex + 1,
            value,
            timestamp: reading.timestamp,
          });
        });
      });
    });

    // Sort by timestamp for chronological order
    allDataPoints.sort((a, b) => a.timestamp - b.timestamp);

    return {
      title: `PPG Readings (${availablePositions.length} position${
        availablePositions.length > 1 ? 's' : ''
      })`,
      availablePositions,
      headers: [
        'Position',
        'Reading #',
        'Value Index',
        'PPG Value',
        'Timestamp',
        'Date Time',
      ],
      data: allDataPoints.map(point => [
        point.position.toUpperCase(),
        point.readingNumber,
        point.valueIndex,
        Number(point.value), // Ensure numeric format
        point.timestamp,
        new Date(point.timestamp).toLocaleString(),
      ]),
      summary: {
        totalDataPoints: allDataPoints.length,
        totalReadings: availablePositions.reduce(
          (sum, pos) => sum + ppgReadings[pos].length,
          0,
        ),
        positionBreakdown: availablePositions.reduce((acc, pos) => {
          acc[pos] = {
            readings: ppgReadings[pos].length,
            dataPoints: ppgReadings[pos].reduce(
              (sum, r) => sum + r.values.length,
              0,
            ),
          };
          return acc;
        }, {} as Record<Position, any>),
      },
    };
  }

  /**
   * Generate dynamic filename based on available data
   */
  private static generateDynamicFileName(
    user: User,
    analysis: ReturnType<typeof ExcelExportService.analyzeDataAvailability>,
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
   * Enhanced data availability check
   */
  static hasDataToExport(
    naadiReadings: Record<Position, NaadiReading[]>,
    ppgReadings: Record<Position, PpgReading[]>,
  ): boolean {
    const analysis = this.analyzeDataAvailability(naadiReadings, ppgReadings);
    return !analysis.isEmpty;
  }

  /**
   * Get dynamic export status with detailed information
   */
  static getExportStatus(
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
    const analysis = this.analyzeDataAvailability(naadiReadings, {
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
  static getExportPreview(
    naadiReadings: Record<Position, NaadiReading[]>,
    ppgReadings: Record<Position, PpgReading[]>,
  ): string {
    const analysis = this.analyzeDataAvailability(naadiReadings, ppgReadings);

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
}
