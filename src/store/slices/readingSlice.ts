// src/store/slices/readingSlice.ts

import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import {
  NaadiReading,
  PpgReading,
  ReadingSummary,
  Position,
} from '../../types/Readings';
import { ReadingUtils } from '../../services/data/ReadingUtils';

interface ReadingState {
  // Current session state
  currentPosition: Position;
  isCapturing: boolean;
  sessionStartTime: number | null;

  // Reading data - organized by position like your Flutter app
  naadiReadings: {
    vat: NaadiReading[];
    pit: NaadiReading[];
    kaf: NaadiReading[];
  };

  ppgReadings: {
    vat: PpgReading[];
    pit: PpgReading[];
    kaf: PpgReading[];
  };

  // Reading counts for auto-stop (30 readings per position)
  readingCounts: {
    vat: number;
    pit: number;
    kaf: number;
  };

  // Current reading display
  latestNaadiReading: NaadiReading | null;
  currentPressure: number | null;

  // Session completion
  targetReadingsPerPosition: number;
  isAllPositionsComplete: boolean;

  // Reading summary for home screen
  lastReadingSummary: ReadingSummary | null;

  // UI state
  isExporting: boolean;
  isSubmitting: boolean;
  error: string | null;
}

const initialState: ReadingState = {
  currentPosition: 'vat',
  isCapturing: false,
  sessionStartTime: null,

  naadiReadings: {
    vat: [],
    pit: [],
    kaf: [],
  },

  ppgReadings: {
    vat: [],
    pit: [],
    kaf: [],
  },

  readingCounts: {
    vat: 0,
    pit: 0,
    kaf: 0,
  },

  latestNaadiReading: null,
  currentPressure: null,
  targetReadingsPerPosition: 30,
  isAllPositionsComplete: false,
  lastReadingSummary: null,
  isExporting: false,
  isSubmitting: false,
  error: null,
};

const readingSlice = createSlice({
  name: 'reading',
  initialState,
  reducers: {
    // Session control
    initializeReading: state => {
      state.naadiReadings = { vat: [], pit: [], kaf: [] };
      state.ppgReadings = { vat: [], pit: [], kaf: [] };
      state.readingCounts = { vat: 0, pit: 0, kaf: 0 };
      state.currentPosition = 'vat';
      state.isCapturing = false;
      state.sessionStartTime = null;
      state.latestNaadiReading = null;
      state.currentPressure = null;
      state.isAllPositionsComplete = false;
      state.error = null;
    },

    startCapture: state => {
      state.isCapturing = true;
      if (!state.sessionStartTime) {
        state.sessionStartTime = Date.now();
      }
      state.error = null;
      console.log(
        `🚀 Started capturing for ${state.currentPosition.toUpperCase()} position`,
      );
    },

    stopCapture: state => {
      state.isCapturing = false;
      console.log(
        `⏹️ Stopped capturing for ${state.currentPosition.toUpperCase()} position`,
      );
    },

    // Position management (matching Flutter PositionManager)
    moveToNextPosition: state => {
      const positions: Position[] = ['vat', 'pit', 'kaf'];
      const currentIndex = positions.indexOf(state.currentPosition);
      if (currentIndex < positions.length - 1) {
        state.currentPosition = positions[currentIndex + 1];
        state.latestNaadiReading = null;
        state.currentPressure = null;
        console.log(
          `➡️ Moved to ${state.currentPosition.toUpperCase()} position`,
        );
      }
    },

    moveToPreviousPosition: state => {
      const positions: Position[] = ['vat', 'pit', 'kaf'];
      const currentIndex = positions.indexOf(state.currentPosition);
      if (currentIndex > 0) {
        state.currentPosition = positions[currentIndex - 1];
        state.latestNaadiReading = null;
        state.currentPressure = null;
        console.log(
          `⬅️ Moved to ${state.currentPosition.toUpperCase()} position`,
        );
      }
    },

    setCurrentPosition: (state, action: PayloadAction<Position>) => {
      state.currentPosition = action.payload;
      state.latestNaadiReading = null;
      state.currentPressure = null;
      console.log(`📍 Position set to ${state.currentPosition.toUpperCase()}`);
    },

    // 🎯 CORE: Naadi Reading Processing (matching Flutter _processNaadiReading)
    addNaadiReading: (state, action: PayloadAction<NaadiReading>) => {
      const reading = action.payload;
      const position = reading.metricName as Position;

      // Validate reading position matches current position
      if (position !== state.currentPosition) {
        console.warn(
          `⚠️ Reading position (${position}) doesn't match current position (${state.currentPosition})`,
        );
      }

      // Add to correct position array
      state.naadiReadings[position].push(reading);
      state.readingCounts[position] = state.naadiReadings[position].length;

      // Update current reading display
      if (position === state.currentPosition) {
        state.latestNaadiReading = reading;
        state.currentPressure = reading.pressure;
      }

      console.log(
        `📊 Naadi reading added for ${position.toUpperCase()}: ${reading.amount.toFixed(
          2,
        )} (Count: ${state.readingCounts[position]}/30)`,
      );

      // 🎯 AUTO-STOP: Stop capture at 30 readings (matching Flutter auto-stop)
      if (state.readingCounts[position] >= state.targetReadingsPerPosition) {
        state.isCapturing = false;
        console.log(
          `🎯 Target reached for ${position.toUpperCase()}: ${
            state.readingCounts[position]
          } readings - STOPPING CAPTURE`,
        );
      }

      // Check if all positions complete
      state.isAllPositionsComplete = ReadingUtils.isAllPositionsComplete(
        state.naadiReadings,
        state.targetReadingsPerPosition,
      );
    },

    // 🎯 CORE: PPG Reading Processing (high-frequency data)
    addPpgReading: (state, action: PayloadAction<PpgReading>) => {
      const reading = action.payload;
      const position = reading.position as Position;

      // Add to correct position array
      state.ppgReadings[position].push(reading);

      // Note: PPG readings are high-frequency, so we don't log every one to avoid spam
      if (state.ppgReadings[position].length % 100 === 0) {
        console.log(
          `📈 PPG readings for ${position.toUpperCase()}: ${
            state.ppgReadings[position].length
          } total`,
        );
      }
    },

    // Reset operations (matching Flutter reset functions)
    resetAllReadings: state => {
      state.naadiReadings = { vat: [], pit: [], kaf: [] } as Record<
        Position,
        NaadiReading[]
      >;
      state.ppgReadings = { vat: [], pit: [], kaf: [] } as Record<
        Position,
        PpgReading[]
      >;
      state.readingCounts = { vat: 0, pit: 0, kaf: 0 } as Record<
        Position,
        number
      >;
      state.currentPosition = 'vat';
      state.latestNaadiReading = null;
      state.currentPressure = null;
      state.isCapturing = false;
      state.isAllPositionsComplete = false;
      console.log('🔄 All readings reset - Back to VAT position');
    },

    resetCurrentPosition: state => {
      const position = state.currentPosition;
      state.naadiReadings[position] = [];
      state.ppgReadings[position] = [];
      state.readingCounts[position] = 0;
      state.latestNaadiReading = null;
      state.currentPressure = null;
      state.isAllPositionsComplete = false;
      console.log(`🔄 ${position.toUpperCase()} position reset`);
    },

    // Export and submission state
    setExporting: (state, action: PayloadAction<boolean>) => {
      state.isExporting = action.payload;
    },

    setSubmitting: (state, action: PayloadAction<boolean>) => {
      state.isSubmitting = action.payload;
    },

    // Reading summary for home screen averages
    setReadingSummary: (state, action: PayloadAction<ReadingSummary>) => {
      state.lastReadingSummary = action.payload;
    },

    // Error handling
    setError: (state, action: PayloadAction<string | null>) => {
      state.error = action.payload;
    },

    clearError: state => {
      state.error = null;
    },
  },
});

export const {
  initializeReading,
  startCapture,
  stopCapture,
  moveToNextPosition,
  moveToPreviousPosition,
  setCurrentPosition,
  addNaadiReading,
  addPpgReading,
  resetAllReadings,
  resetCurrentPosition,
  setExporting,
  setSubmitting,
  setReadingSummary,
  setError,
  clearError,
} = readingSlice.actions;

export default readingSlice.reducer;

// 🎯 SELECTORS: Easy access to reading state
export const selectReadingState = (state: { reading: ReadingState }) =>
  state.reading;
export const selectCurrentPosition = (state: { reading: ReadingState }) =>
  state.reading.currentPosition;
export const selectIsCapturing = (state: { reading: ReadingState }) =>
  state.reading.isCapturing;
export const selectNaadiReadings = (state: { reading: ReadingState }) =>
  state.reading.naadiReadings;
export const selectPpgReadings = (state: { reading: ReadingState }) =>
  state.reading.ppgReadings;
export const selectReadingCounts = (state: { reading: ReadingState }) =>
  state.reading.readingCounts;
export const selectLatestReading = (state: { reading: ReadingState }) =>
  state.reading.latestNaadiReading;
export const selectIsAllComplete = (state: { reading: ReadingState }) =>
  state.reading.isAllPositionsComplete;
export const selectCurrentPositionCount = (state: { reading: ReadingState }) =>
  state.reading.readingCounts[state.reading.currentPosition];
export const selectTotalReadings = (state: { reading: ReadingState }) =>
  ReadingUtils.getTotalReadings(state.reading.naadiReadings);
