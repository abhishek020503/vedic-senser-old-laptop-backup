// src/navigation/AppNavigator.tsx

import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import {
  createNativeStackNavigator,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { useAppSelector } from '../store';

// Import screens
import HomeScreen from '../screens/HomeScreen';
import DeviceScanScreen from '../screens/DeviceScanScreen';
import { ReadingScreen } from '../screens/ReadingScreen';

// Define navigation types
export type RootStackParamList = {
  Home: undefined;
  DeviceScan: undefined;
  ReadingScreen: undefined;
};

export type HomeScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Home'
>;
export type DeviceScanScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'DeviceScan'
>;
export type ReadingScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'ReadingScreen'
>;

const Stack = createNativeStackNavigator<RootStackParamList>();

export const AppNavigator: React.FC = () => {
  return (
    <NavigationContainer>
      <Stack.Navigator
        initialRouteName="Home"
        screenOptions={{
          headerStyle: {
            backgroundColor: '#2196F3',
          },
          headerTintColor: '#fff',
          headerTitleStyle: {
            fontWeight: 'bold',
          },
        }}
      >
        {/* Home Screen - User onboarding */}
        <Stack.Screen
          name="Home"
          component={HomeScreen}
          options={{
            title: 'VedicSensor',
            headerLeft: () => null, // Disable back button on home
          }}
        />

        {/* Device Scan Screen */}
        <Stack.Screen
          name="DeviceScan"
          component={DeviceScanScreen}
          options={{
            title: 'Connect Device',
            headerBackTitle: 'Home',
          }}
        />

        {/* Reading Screen */}
        <Stack.Screen
          name="ReadingScreen"
          component={ReadingScreen}
          options={{
            title: 'Pulse Reading',
            headerBackTitle: 'Devices',
            // Prevent going back accidentally during readings
            gestureEnabled: false,
          }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
};
