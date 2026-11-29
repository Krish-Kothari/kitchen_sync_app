import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import AppNavigator from './src/navigation/AppNavigator';
import {
  navigateFromNotification,
  navigationRef,
} from './src/navigation/navigationRef';
import {
  attachNotificationDeepLinks,
  registerExpoPushToken,
} from './src/services/pushNotifications';

export const NAVIGATION_STATE_KEY = '@cloudpool_navigation_state';

function PushNotificationBridge() {
  const { isAuthenticated, isLocationVerified } = useAuth();

  useEffect(() => {
    if (!isAuthenticated || !isLocationVerified) return undefined;

    registerExpoPushToken();
    const detach = attachNotificationDeepLinks((screen, params) => {
      navigateFromNotification(screen, params);
    });

    return detach;
  }, [isAuthenticated, isLocationVerified]);

  return null;
}

export default function App() {
  const [initialNavigationState, setInitialNavigationState] = useState(undefined);
  const [navigationStateHydrated, setNavigationStateHydrated] = useState(false);

  useEffect(() => {
    async function hydrateNavigation() {
      try {
        const raw = await AsyncStorage.getItem(NAVIGATION_STATE_KEY);
        if (raw) {
          setInitialNavigationState(JSON.parse(raw));
        }
      } catch (_err) {
        // A corrupted navigation preference must not prevent app startup.
      } finally {
        setNavigationStateHydrated(true);
      }
    }
    hydrateNavigation();
  }, []);

  async function persistNavigationState(state) {
    if (!state) return;
    try {
      await AsyncStorage.setItem(NAVIGATION_STATE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Navigation persistence is non-blocking.
    }
  }

  if (!navigationStateHydrated) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer
          ref={navigationRef}
          initialState={initialNavigationState}
          onStateChange={persistNavigationState}
        >
          <StatusBar style="dark" />
          <PushNotificationBridge />
          <AppNavigator />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
