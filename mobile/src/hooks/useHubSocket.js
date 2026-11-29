import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { connectHubSocket, joinHubRoom } from '../services/socket';

export default function useHubSocket({
  onPoolUpdated,
  onPoolCreated,
  onTierUnlocked,
} = {}) {
  const { token, hubRoomKey } = useAuth();
  const [connected, setConnected] = useState(false);

  const handlersRef = useRef({ onPoolUpdated, onPoolCreated, onTierUnlocked });

  useEffect(() => {
    handlersRef.current = { onPoolUpdated, onPoolCreated, onTierUnlocked };
  }, [onPoolUpdated, onPoolCreated, onTierUnlocked]);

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
    };

    const handleDisconnect = () => {
      setConnected(false);
    };

    const handlePoolUpdated = (payload) => {
      handlersRef.current.onPoolUpdated?.(payload);
    };

    const handlePoolCreated = (payload) => {
      handlersRef.current.onPoolCreated?.(payload);
    };

    const handleTierUnlocked = (payload) => {
      handlersRef.current.onTierUnlocked?.(payload);
    };

    sock.on('connect', handleConnect);
    sock.on('disconnect', handleDisconnect);
    sock.on('pool:updated', handlePoolUpdated);
    sock.on('pool:created', handlePoolCreated);
    sock.on('pool:tier_unlocked', handleTierUnlocked);

    return () => {
      sock.off('connect', handleConnect);
      sock.off('disconnect', handleDisconnect);
      sock.off('pool:updated', handlePoolUpdated);
      sock.off('pool:created', handlePoolCreated);
      sock.off('pool:tier_unlocked', handleTierUnlocked);
    };
  }, [token, hubRoomKey]);

  return { connected };
}
