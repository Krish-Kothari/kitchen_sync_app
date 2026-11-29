import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { kitchenApi } from './api';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: AppState.currentState !== 'active',
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function registerExpoPushToken() {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('pool-alerts', {
        name: 'Wholesale Pool Alerts',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 200, 150, 200],
        lightColor: '#15803D',
      });
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      return null;
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      Constants?.easConfig?.projectId ||
      undefined;

    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );

    const expoPushToken = tokenResponse?.data;
    if (expoPushToken) {
      await kitchenApi.updatePushToken(expoPushToken);
    }

    return expoPushToken || null;
  } catch (err) {
    // Emulators without Google Play Services or physical push credentials will fail cleanly here
    console.warn('[push] Token registration skipped:', err.message);
    return null;
  }
}

export function attachNotificationDeepLinks(onNavigate) {
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response?.notification?.request?.content?.data || {};
    if (data.screen && typeof onNavigate === 'function') {
      onNavigate(data.screen, {
        focusPoolId: data.poolId || null,
        event: data.event || null,
      });
    }
  });

  // Handle cold-start notification tap if app was launched directly from a push alert
  Notifications.getLastNotificationResponseAsync()
    .then((lastResponse) => {
      const data = lastResponse?.notification?.request?.content?.data || {};
      if (data.screen && typeof onNavigate === 'function') {
        onNavigate(data.screen, {
          focusPoolId: data.poolId || null,
          event: data.event || null,
        });
      }
    })
    .catch(() => {});

  return () => subscription.remove();
}
