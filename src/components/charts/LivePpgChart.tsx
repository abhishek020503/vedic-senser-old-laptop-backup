// src/components/charts/LivePpgChart.tsx

import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, StyleSheet, Dimensions } from 'react-native';
import Svg, { Polyline, Line, Text as SvgText, G } from 'react-native-svg';
import { PpgReading, Position } from '../../types/Readings';

interface LivePpgChartProps {
  ppgReadings: {
    vat: PpgReading[];
    pit: PpgReading[];
    kaf: PpgReading[];
  };
  currentPosition: Position;
  isAllThreeMode: boolean;
  isCapturing: boolean;
}

const CHART_WIDTH = Dimensions.get('window').width - 40;
const CHART_HEIGHT = 300;
const PADDING = 60;
const GRAPH_WIDTH = CHART_WIDTH - PADDING * 2;
const GRAPH_HEIGHT = CHART_HEIGHT - PADDING * 2;
const MAX_DATA_POINTS = 100; // Show last 100 data points for performance

// Color scheme: VAT (Blue), PIT (Red), KAF (Orange)
// Red values are darker/more opaque, IR values are lighter/less opaque
const COLORS = {
  vatRed: '#2196F3',    // Blue - darker for Red
  vatIr: '#64B5F6',     // Blue - lighter for IR
  pitRed: '#F44336',    // Red - darker for Red
  pitIr: '#EF5350',     // Red - lighter for IR
  kafRed: '#FF9800',    // Orange - darker for Red
  kafIr: '#FFB74D',     // Orange - lighter for IR
};

export const LivePpgChart: React.FC<LivePpgChartProps> = ({
  ppgReadings,
  currentPosition,
  isAllThreeMode,
  isCapturing,
}) => {
  // Force re-render when readings change for real-time updates
  const [updateKey, setUpdateKey] = useState(0);
  
  useEffect(() => {
    // Update chart when readings change
    const totalReadings = ppgReadings.vat.length + ppgReadings.pit.length + ppgReadings.kaf.length;
    if (totalReadings > 0) {
      setUpdateKey(prev => prev + 1);
    }
  }, [ppgReadings.vat.length, ppgReadings.pit.length, ppgReadings.kaf.length]);

  // Format timestamp to hh:mm:ss
  const formatTime = (timestamp: number): string => {
    const date = new Date(timestamp);
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    const seconds = date.getSeconds().toString().padStart(2, '0');
    return `${hours}:${minutes}:${seconds}`;
  };

  // Prepare chart data based on capture mode
  const chartData = useMemo(() => {
    let readingsToShow: PpgReading[] = [];
    let activePositions: Position[] = [];

    if (isAllThreeMode) {
      // Show all three positions - combine and sort by timestamp
      activePositions = ['vat', 'pit', 'kaf'];
      readingsToShow = [
        ...ppgReadings.vat.map(r => ({ ...r, position: 'vat' as Position })),
        ...ppgReadings.pit.map(r => ({ ...r, position: 'pit' as Position })),
        ...ppgReadings.kaf.map(r => ({ ...r, position: 'kaf' as Position })),
      ].sort((a, b) => a.timestamp - b.timestamp);
    } else {
      // Show only current position
      activePositions = [currentPosition];
      readingsToShow = ppgReadings[currentPosition];
    }

    // Limit to last MAX_DATA_POINTS for performance
    const limitedReadings = readingsToShow.slice(-MAX_DATA_POINTS);

    if (limitedReadings.length === 0) {
      return {
        datasets: [],
        colors: [],
        labels: [],
        minValue: 0,
        maxValue: 1000,
        xAxisLabels: [],
        timestamps: [],
      };
    }

    // Create datasets for each parameter
    const datasets: Array<{ values: number[]; timestamps: number[] }> = [];
    const colors: string[] = [];
    const labels: string[] = [];

    // Build datasets based on active positions
    if (activePositions.includes('vat')) {
      const vatRedData = limitedReadings.filter(r => r.position === 'vat');
      if (vatRedData.length > 0) {
        datasets.push({
          values: vatRedData.map(r => r.red),
          timestamps: vatRedData.map(r => r.timestamp),
        });
        colors.push(COLORS.vatRed);
        labels.push('VAT Red');
      }

      const vatIrData = limitedReadings.filter(r => r.position === 'vat');
      if (vatIrData.length > 0) {
        datasets.push({
          values: vatIrData.map(r => r.ir),
          timestamps: vatIrData.map(r => r.timestamp),
        });
        colors.push(COLORS.vatIr);
        labels.push('VAT IR');
      }
    }

    if (activePositions.includes('pit')) {
      const pitRedData = limitedReadings.filter(r => r.position === 'pit');
      if (pitRedData.length > 0) {
        datasets.push({
          values: pitRedData.map(r => r.red),
          timestamps: pitRedData.map(r => r.timestamp),
        });
        colors.push(COLORS.pitRed);
        labels.push('PIT Red');
      }

      const pitIrData = limitedReadings.filter(r => r.position === 'pit');
      if (pitIrData.length > 0) {
        datasets.push({
          values: pitIrData.map(r => r.ir),
          timestamps: pitIrData.map(r => r.timestamp),
        });
        colors.push(COLORS.pitIr);
        labels.push('PIT IR');
      }
    }

    if (activePositions.includes('kaf')) {
      const kafRedData = limitedReadings.filter(r => r.position === 'kaf');
      if (kafRedData.length > 0) {
        datasets.push({
          values: kafRedData.map(r => r.red),
          timestamps: kafRedData.map(r => r.timestamp),
        });
        colors.push(COLORS.kafRed);
        labels.push('KAF Red');
      }

      const kafIrData = limitedReadings.filter(r => r.position === 'kaf');
      if (kafIrData.length > 0) {
        datasets.push({
          values: kafIrData.map(r => r.ir),
          timestamps: kafIrData.map(r => r.timestamp),
        });
        colors.push(COLORS.kafIr);
        labels.push('KAF IR');
      }
    }

    // Calculate min and max values for Y-axis
    const allValues = datasets.flatMap(ds => ds.values);
    const minValue = Math.min(...allValues, 0);
    const maxValue = Math.max(...allValues, 1000);

    // Get x-axis labels (every 10th point)
    const xAxisLabels = limitedReadings
      .filter((_, index) => index % 10 === 0)
      .map(r => formatTime(r.timestamp));

    return {
      datasets,
      colors,
      labels,
      minValue,
      maxValue,
      xAxisLabels,
      timestamps: limitedReadings.map(r => r.timestamp),
    };
  }, [ppgReadings, currentPosition, isAllThreeMode, updateKey]);

  // Convert value to Y coordinate
  const valueToY = (value: number, min: number, max: number): number => {
    if (max === min) return GRAPH_HEIGHT / 2;
    const ratio = (value - min) / (max - min);
    return GRAPH_HEIGHT - ratio * GRAPH_HEIGHT;
  };

  // Convert index to X coordinate
  const indexToX = (index: number, total: number): number => {
    if (total <= 1) return PADDING;
    return PADDING + (index / (total - 1)) * GRAPH_WIDTH;
  };

  if (!isCapturing && chartData.datasets.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.emptyText}>
          Start capture to see live graph
        </Text>
      </View>
    );
  }

  if (chartData.datasets.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.emptyText}>Waiting for data...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Live PPG Chart</Text>
        <Text style={styles.subtitle}>
          {isAllThreeMode
            ? 'All Positions (VAT, PIT, KAF)'
            : `${currentPosition.toUpperCase()} Position`}
        </Text>
      </View>

      <View style={styles.legend}>
        {chartData.labels.map((label, index) => (
          <View key={index} style={styles.legendItem}>
            <View
              style={[
                styles.legendColor,
                { backgroundColor: chartData.colors[index] },
              ]}
            />
            <Text style={styles.legendText}>{label}</Text>
          </View>
        ))}
      </View>

      <View style={styles.chartContainer}>
        <Svg width={CHART_WIDTH} height={CHART_HEIGHT}>

          {/* Y-axis */}
          <Line
            x1={PADDING}
            y1={PADDING}
            x2={PADDING}
            y2={PADDING + GRAPH_HEIGHT}
            stroke="#666"
            strokeWidth="2"
          />

          {/* X-axis */}
          <Line
            x1={PADDING}
            y1={PADDING + GRAPH_HEIGHT}
            x2={PADDING + GRAPH_WIDTH}
            y2={PADDING + GRAPH_HEIGHT}
            stroke="#666"
            strokeWidth="2"
          />

          {/* Y-axis labels */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio, index) => {
            const value = chartData.minValue + (chartData.maxValue - chartData.minValue) * (1 - ratio);
            const y = PADDING + GRAPH_HEIGHT * ratio;
            return (
              <G key={`y-label-${index}`}>
                <Line
                  x1={PADDING - 5}
                  y1={y}
                  x2={PADDING}
                  y2={y}
                  stroke="#999"
                  strokeWidth="1"
                />
                <SvgText
                  x={PADDING - 10}
                  y={y + 4}
                  fontSize="10"
                  fill="#666"
                  textAnchor="end"
                >
                  {Math.round(value).toLocaleString()}
                </SvgText>
              </G>
            );
          })}

          {/* X-axis labels */}
          {chartData.xAxisLabels.map((label, index) => {
            const labelIndex = index * 10;
            const timestampsLength = chartData.timestamps?.length || 0;
            if (labelIndex >= timestampsLength) return null;
            const x = indexToX(labelIndex, timestampsLength);
            return (
              <G key={`x-label-${index}`}>
                <Line
                  x1={x}
                  y1={PADDING + GRAPH_HEIGHT}
                  x2={x}
                  y2={PADDING + GRAPH_HEIGHT + 5}
                  stroke="#999"
                  strokeWidth="1"
                />
                <SvgText
                  x={x}
                  y={PADDING + GRAPH_HEIGHT + 20}
                  fontSize="10"
                  fill="#666"
                  textAnchor="middle"
                  rotation={-45}
                  origin={`${x}, ${PADDING + GRAPH_HEIGHT + 20}`}
                >
                  {label}
                </SvgText>
              </G>
            );
          })}

          {/* Draw lines for each dataset */}
          {chartData.datasets.map((dataset, datasetIndex) => {
            if (dataset.values.length === 0) return null;

            const points = dataset.values
              .map((value, index) => {
                const x = indexToX(index, dataset.values.length);
                const y = PADDING + valueToY(value, chartData.minValue, chartData.maxValue);
                return `${x},${y}`;
              })
              .join(' ');

            // Determine opacity based on whether it's Red or IR
            const isRed = chartData.labels[datasetIndex].includes('Red');
            const opacity = isRed ? 1.0 : 0.7; // Red is fully opaque, IR is slightly transparent
            
            return (
              <G key={`dataset-${datasetIndex}`}>
                {/* Line */}
                <Polyline
                  points={points}
                  fill="none"
                  stroke={chartData.colors[datasetIndex]}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={opacity}
                />
              </G>
            );
          })}
        </Svg>
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>
          Showing last {Math.min(MAX_DATA_POINTS, chartData.datasets[0]?.values.length || 0)} readings
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 16,
    margin: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  header: {
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    color: '#666',
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 12,
    gap: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 12,
  },
  legendColor: {
    width: 12,
    height: 12,
    borderRadius: 2,
    marginRight: 6,
  },
  legendText: {
    fontSize: 12,
    color: '#666',
  },
  chartContainer: {
    alignItems: 'center',
    marginVertical: 12,
    backgroundColor: '#FAFAFA',
    borderRadius: 4,
    padding: 8,
  },
  footer: {
    marginTop: 8,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 12,
    color: '#999',
  },
  emptyContainer: {
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 40,
    margin: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 200,
  },
  emptyText: {
    fontSize: 16,
    color: '#999',
    textAlign: 'center',
  },
});
