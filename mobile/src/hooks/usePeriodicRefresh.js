import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';

const REFRESH_INTERVAL_MS = 15000;

export default function usePeriodicRefresh({ onRefresh } = {}) {
  const { token } = useAuth();
  const isFocused = useIsFocused();
  const [appIsActive, setAppIsActive] = useState(AppState.currentState === 'active');
  const onRefreshRef = useRef(onRefresh);
  const hasFocusedBeforeRef = useRef(false);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (!token || !isFocused) return undefined;

    let isAppActive = AppState.currentState === 'active';
    setAppIsActive(isAppActive);

    if (hasFocusedBeforeRef.current && isAppActive) {
      onRefreshRef.current?.();
    }
    hasFocusedBeforeRef.current = true;

    const interval = setInterval(() => {
      if (isAppActive) onRefreshRef.current?.();
    }, REFRESH_INTERVAL_MS);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const resumed = !isAppActive && nextState === 'active';
      isAppActive = nextState === 'active';
      setAppIsActive(isAppActive);
      if (resumed) onRefreshRef.current?.();
    });

    return () => {
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [token, isFocused]);

  return { active: Boolean(token && isFocused && appIsActive) };
}
