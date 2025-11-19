// src/services/export/ExcelExportService.ts - Core Excel export service

import { Platform } from 'react-native';
import ExcelJS from 'exceljs';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { Buffer } from 'buffer';
import { User } from '../../types/User';
import { NaadiReading, PpgReading, Position } from '../../types/Readings';
import { requestStoragePermissions } from '../../utils/helper';
import {
  EXCEL_COLUMN_MAPPING,
  analyzeDataAvailability,
  createDynamicUserDetailsSheet,
  createDynamicNaadiSheet,
  createDynamicPpgSheet,
  generateDynamicFileName,
  hasDataToExport,
  getExportStatus,
  getExportPreview,
  DataAnalysis,
} from '../../utils/excelHelper';

// Mock Excel service - You'll need to install: npm install xlsx react-native-fs react-native-share
export class ExcelExportService {
  private static async requestStoragePermission(): Promise<boolean> {
    return requestStoragePermissions();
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
      const dataAnalysis = analyzeDataAvailability(
        naadiReadings,
        ppgReadings,
      );

      if (dataAnalysis.isEmpty) {
        throw new Error('No data available for export');
      }

      console.log('Export analysis:', dataAnalysis);

      // Create dynamic Excel structure based on available data
      const excelData = {
        userDetails: createDynamicUserDetailsSheet(
          user,
          naadiReadings,
          ppgReadings,
          dataAnalysis,
        ),
        naadiData: dataAnalysis.hasNaadiData
          ? createDynamicNaadiSheet(
              naadiReadings,
              dataAnalysis.naadiPositions,
            )
          : null,
        ppgData: dataAnalysis.hasPpgData
          ? createDynamicPpgSheet(ppgReadings, dataAnalysis.ppgPositions)
          : null,
      };

      // Generate dynamic filename
      const fileName = generateDynamicFileName(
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
    const mapping = EXCEL_COLUMN_MAPPING.userDetails;

    // Add title and basic info using mapping
    userDetailsSheet.addRow([mapping.title]);
    userDetailsSheet.addRow([mapping.columns.exportDate, excelData.userDetails.exportDate]);
    userDetailsSheet.addRow([mapping.columns.sessionStatus, dataAnalysis.sessionStatus]);
    userDetailsSheet.addRow([]);

    // Add user info using mapping
    userDetailsSheet.addRow([mapping.sections.userInfo]);
    userDetailsSheet.addRow([mapping.columns.userName, excelData.userDetails.user.name]);
    userDetailsSheet.addRow([mapping.columns.userId, excelData.userDetails.user.id]);
    userDetailsSheet.addRow([mapping.columns.userUserId, excelData.userDetails.user.userId]);
    userDetailsSheet.addRow([]);

    // Add Naadi summary if available using mapping
    if (excelData.userDetails.naadiSummary) {
      userDetailsSheet.addRow([mapping.sections.naadiSummary]);
      userDetailsSheet.addRow([
        mapping.naadiMetrics.totalReadings,
        excelData.userDetails.naadiSummary.totalReadings,
      ]);
      userDetailsSheet.addRow([
        mapping.naadiMetrics.completedPositions,
        excelData.userDetails.naadiSummary.completedPositions.join(', '),
      ]);
      userDetailsSheet.addRow([]);

      // Add position-specific data using mapping
      Object.entries(excelData.userDetails.naadiSummary.data).forEach(
        ([pos, data]: [string, any]) => {
          userDetailsSheet.addRow([mapping.naadiMetrics.positionCount(pos), data.count]);
          userDetailsSheet.addRow([mapping.naadiMetrics.positionAverage(pos), data.average]);
          userDetailsSheet.addRow([mapping.naadiMetrics.positionMin(pos), data.stats.min]);
          userDetailsSheet.addRow([mapping.naadiMetrics.positionMax(pos), data.stats.max]);
          userDetailsSheet.addRow([mapping.naadiMetrics.positionAvgPressure(pos), data.stats.avgPressure]);
          userDetailsSheet.addRow([mapping.naadiMetrics.positionMinPressure(pos), data.stats.minPressure]);
          userDetailsSheet.addRow([mapping.naadiMetrics.positionMaxPressure(pos), data.stats.maxPressure]);
        },
      );
      userDetailsSheet.addRow([]);
    }

    // Add PPG summary if available using mapping
    if (excelData.userDetails.ppgSummary) {
      userDetailsSheet.addRow([mapping.sections.ppgSummary]);
      userDetailsSheet.addRow([
        mapping.ppgMetrics.totalReadings,
        excelData.userDetails.ppgSummary.totalReadings,
      ]);
      userDetailsSheet.addRow([
        mapping.ppgMetrics.totalDataPoints,
        excelData.userDetails.ppgSummary.totalDataPoints,
      ]);
      userDetailsSheet.addRow([]);

      // Add position-specific PPG data using mapping
      Object.entries(excelData.userDetails.ppgSummary.data).forEach(
        ([pos, data]: [string, any]) => {
          userDetailsSheet.addRow([mapping.ppgMetrics.positionReadings(pos), data.readingCount]);
          userDetailsSheet.addRow([mapping.ppgMetrics.positionDataPoints(pos), data.dataPoints]);
        },
      );
      userDetailsSheet.addRow([]);
    }

    // --- Naadi Sheet ---
    if (dataAnalysis.hasNaadiData && excelData.naadiData) {
      const naadiSheet = workbook.addWorksheet(EXCEL_COLUMN_MAPPING.naadiReadings.sheetName);

      // Add headers from mapping
      naadiSheet.addRow(excelData.naadiData.headers);

      // Add data rows
      excelData.naadiData.data.forEach((row: any) => {
        naadiSheet.addRow(row);
      });

      console.log(`Added ${excelData.naadiData.data.length} Naadi data rows`);
    }

    // --- PPG Sheet ---
    if (dataAnalysis.hasPpgData && excelData.ppgData) {
      const ppgSheet = workbook.addWorksheet(EXCEL_COLUMN_MAPPING.ppgReadings.sheetName);

      // Add headers from mapping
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

  // Static utility methods - delegate to helper functions
  static hasDataToExport(
    naadiReadings: Record<Position, NaadiReading[]>,
    ppgReadings: Record<Position, PpgReading[]>,
  ): boolean {
    return hasDataToExport(naadiReadings, ppgReadings);
  }

  static getExportStatus(
    naadiReadings: Record<Position, NaadiReading[]>,
    currentPosition: Position,
  ) {
    return getExportStatus(naadiReadings, currentPosition);
  }

  static getExportPreview(
    naadiReadings: Record<Position, NaadiReading[]>,
    ppgReadings: Record<Position, PpgReading[]>,
  ): string {
    return getExportPreview(naadiReadings, ppgReadings);
  }
}
