import { createNavigationContainerRef } from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef();

let pendingNotificationNavigation = null;

function retryNotificationNavigation() {
  if (!navigationRef.isReady() || !pendingNotificationNavigation) return;
  const { screenName, params } = pendingNotificationNavigation;
  pendingNotificationNavigation = null;
  navigateFromNotification(screenName, params);
}

export function navigateFromNotification(screenName, params = {}) {
  if (!navigationRef.isReady()) {
    pendingNotificationNavigation = { screenName, params };
    setTimeout(retryNotificationNavigation, 100);
    return false;
  }

  const validTabs = ['PoolMap', 'Catalog', 'Orders', 'Analytics', 'Profile'];
  if (validTabs.includes(screenName)) {
    navigationRef.navigate('MainTabs', {
      screen: screenName,
      params,
    });
    return true;
  }

  navigationRef.navigate(screenName, params);
  return true;
}
