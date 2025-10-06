// src/store/index.ts

import { configureStore, combineReducers } from '@reduxjs/toolkit';
import { persistStore, persistReducer } from 'redux-persist';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TypedUseSelectorHook, useDispatch, useSelector } from 'react-redux';

import appReducer from './slices/appSlice';
import bluetoothReducer from './slices/bluetoothSlice';
import readingReducer from './slices/readingSlice';

const persistConfig = {
  key: 'root',
  storage: AsyncStorage,
  whitelist: ['app'], // Only persist app slice - bluetooth and reading are session-based
};

const rootReducer = combineReducers({
  app: appReducer,
  bluetooth: bluetoothReducer,
  reading: readingReducer, // 🎯 Added reading slice
});

const persistedReducer = persistReducer(persistConfig, rootReducer);

export const store = configureStore({
  reducer: persistedReducer,
  middleware: getDefaultMiddleware =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: ['persist/PERSIST', 'persist/REHYDRATE'],
        ignoredPaths: ['register', 'reading.naadiReadings', 'reading.ppgReadings'],
        warnAfter: 128, // Increase warning threshold from 32ms to 128ms
      },
    }),
});

export const persistor = persistStore(store);

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
