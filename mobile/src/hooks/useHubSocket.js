import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../context/AuthContext';
import {
  connectHubSocket,
  ensureSocketForegroundSync,
  joinHubRoom,
} from '../services/socket';

export default function useHubSocket({
  onPoolUpdated,
  onPoolCreated,
  onTierUnlocked,
  onReconnectResync,
} = {}) {
  const { token, hubRoomKey } = useAuth();
  const [connected, setConnected] = useState(false);

  const appStateRef = useRef(AppState.currentState);
  const wasDisconnectedRef = useRef(false);
  const handlersRef = useRef({
    onPoolUpdated,
    onPoolCreated,
    onTierUnlocked,
    onReconnectResync,
  });

  useEffect(() => {
    handlersRef.current = {
      onPoolUpdated,
      onPoolCreated,
      onTierUnlocked,
      onReconnectResync,
    };
  }, [onPoolUpdated, onPoolCreated, onTierUnlocked, onReconnectResync]);

  useEffect(() => {
    if (!token) {
      setConnected(false);
      return undefined;
    }

    const sock = connectHubSocket({ token, hubRoomKey });
    if (!sock) return undefined;

    setConnected(sock.connected);

    const handleConnect = () => {
      setConnected(true);
      if (hubRoomKey) joinHubRoom(hubRoomKey);
      if (wasDisconnectedRef.current) {
        wasDisconnectedRef.current = false;
        handlersRef.current.onReconnectResync?.();
      }
    };

    const handleDisconnect = () => {
      setConnected(false);
      wasDisconnectedRef.current = true;
    };

    const handlePoolUpdated = (payload) => handlersRef.current.onPoolUpdated?.(payload);
    const handlePoolCreated = (payload) => handlersRef.current.onPoolCreated?.(payload);
    const handleTierUnlocked = (payload) => handlersRef.current.onTierUnlocked?.(payload);

    sock.on('connect', handleConnect);
    sock.on('disconnect', handleDisconnect);
    sock.on('pool:updated', handlePoolUpdated);
    sock.on('pool:created', handlePoolCreated);
    sock.on('pool:tier_unlocked', handleTierUnlocked);

    // Re-subscribe to hub room and resync missed pool changes after background resume
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const returnedToForeground =
        /inactive|background/.test(appStateRef.current) && nextState === 'active';

      appStateRef.current = nextState;

      if (returnedToForeground) {
        const reconnecting = ensureSocketForegroundSync(hubRoomKey);
        if (!reconnecting) {
          handlersRef.current.onReconnectResync?.();
        }
      }
    });

    return () => {
      appStateSub.remove();
      sock.off('connect', handleConnect);
      sock.off('disconnect', handleDisconnect);
      sock.off('pool:updated', handlePoolUpdated);
      sock.off('pool:created', handlePoolCreated);
      sock.off('pool:tier_unlocked', handleTierUnlocked);
    };
  }, [token, hubRoomKey]);

  return { connected };
}
