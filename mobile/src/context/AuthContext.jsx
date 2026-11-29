import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  authApi,
  kitchenApi,
  setUnauthorizedHandler,
  TOKEN_STORAGE_KEY,
} from '../services/api';
import { disconnectHubSocket } from '../services/socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(null);
  const [kitchen, setKitchen] = useState(null);
  const [hubRoomKey, setHubRoomKey] = useState(null);
  const [bootstrapping, setBootstrapping] = useState(true);

  const clearSession = useCallback(async () => {
    disconnectHubSocket();
    await AsyncStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setKitchen(null);
    setHubRoomKey(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const data = await kitchenApi.getMe();
    setKitchen(data.kitchen);
    setHubRoomKey(data.hubRoomKey);
    return data;
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      disconnectHubSocket();
      setToken(null);
      setKitchen(null);
      setHubRoomKey(null);
    });

    async function hydrateSession() {
      try {
        const storedToken = await AsyncStorage.getItem(TOKEN_STORAGE_KEY);
        if (!storedToken) return;

        setToken(storedToken);
        const data = await kitchenApi.getMe();
        setKitchen(data.kitchen);
        setHubRoomKey(data.hubRoomKey);
      } catch (_err) {
        await clearSession();
      } finally {
        setBootstrapping(false);
      }
    }

    hydrateSession();
  }, [clearSession]);

  const login = useCallback(async (email, password) => {
    const data = await authApi.login({ email, password });
    await AsyncStorage.setItem(TOKEN_STORAGE_KEY, data.token);
    setToken(data.token);
    setKitchen(data.kitchen);

    try {
      const profile = await kitchenApi.getMe();
      setKitchen(profile.kitchen);
      setHubRoomKey(profile.hubRoomKey);
    } catch (_ignore) {
      // Keep login kitchen payload if profile fetch fails transiently
    }

    return data;
  }, []);

  const register = useCallback(async (payload) => {
    const data = await authApi.register(payload);
    await AsyncStorage.setItem(TOKEN_STORAGE_KEY, data.token);
    setToken(data.token);
    setKitchen(data.kitchen);
    return data;
  }, []);

  const verifyLocation = useCallback(async ({ latitude, longitude, address, locality }) => {
    const data = await kitchenApi.verifyLocation({
      latitude,
      longitude,
      address,
      locality,
    });
    setKitchen(data.kitchen);
    setHubRoomKey(data.hubRoomKey);
    return data;
  }, []);

  const value = {
    token,
    kitchen,
    hubRoomKey,
    bootstrapping,
    isAuthenticated: Boolean(token && kitchen),
    isLocationVerified: Boolean(kitchen?.isVerified),
    login,
    register,
    logout: clearSession,
    refreshProfile,
    verifyLocation,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
