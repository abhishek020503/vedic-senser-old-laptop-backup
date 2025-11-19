// src/types/Readings.ts - TYPES ONLY

export type Position = 'vat' | 'pit' | 'kaf';

export interface NaadiReading {
  metricName: Position; // vat, pit, kaf
  amount: number;
  timestamp: number;
  pressure: number;
}

export interface PpgReading {
  position: Position; // vat, pit, kaf  
  red: number; // Red LED value
  ir: number; // IR LED value
  timestamp: number;
}

export interface ReadingSummary {
  vatAverage: number;
  pitAverage: number;
  kafAverage: number;
  totalReadings: number;
  completedAt: string; // ISO string
}

// UI Component Props Types
export interface ReadingDisplayProps {
  reading: NaadiReading | null;
  position: Position;
  isCapturing: boolean;
}

export interface PositionCardProps {
  position: Position;
  count: number;
  isActive: boolean;
  isComplete: boolean;
  targetCount?: number;
}

export interface ReadingProgressProps {
  currentPosition: Position;
  readingCounts: Record<Position, number>;
  targetPerPosition?: number;
}