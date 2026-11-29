import { createNavigationContainerRef } from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef();

export function navigateFromNotification(screenName, params = {}) {
  if (!navigationRef.isReady()) return false;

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
