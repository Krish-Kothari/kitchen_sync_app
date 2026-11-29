import React, { useEffect } from 'react';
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
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer ref={navigationRef}>
          <StatusBar style="dark" />
          <PushNotificationBridge />
          <AppNavigator />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
