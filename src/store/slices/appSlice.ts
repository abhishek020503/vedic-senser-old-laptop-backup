// src/store/slices/appSlice.ts

import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { User } from '../../types/User';

interface AppState {
  user: User | null;
  isLoading: boolean;
  error: string | null;
}

const initialState: AppState = {
  user: null,
  isLoading: false,
  error: null,
};

const appSlice = createSlice({
  name: 'app',
  initialState,
  reducers: {
    setLoading: (state, action: PayloadAction<boolean>) => {
      state.isLoading = action.payload;
    },
    setError: (state, action: PayloadAction<string | null>) => {
      state.error = action.payload;
    },
    setUser: (state, action: PayloadAction<User>) => {
      state.user = action.payload;
      state.error = null;
    },
    clearUser: state => {
      state.user = null;
      state.error = null;
    },
    clearAllUserData: state => {
      state.user = null;
      state.error = null;
    },
  },
});

export const { setLoading, setError, setUser, clearUser, clearAllUserData } =
  appSlice.actions;

export default appSlice.reducer;
