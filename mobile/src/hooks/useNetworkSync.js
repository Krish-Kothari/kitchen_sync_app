import { useCallback, useEffect, useRef, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { poolApi } from '../services/api';
import {
  getQueuedActions,
  isLikelyNetworkFailure,
  recordQueueAttemptError,
  removeQueuedAction,
  subscribeQueueChanges,
} from '../services/offlineQueue';

/**
 * Monitors device connectivity via NetInfo and automatically flushes cached
 * idempotent pool joins in strict FIFO order whenever internet access recovers.
 */
export default function useNetworkSync({ onOrderSynced, onOrderDropped } = {}) {
  const [isOnline, setIsOnline] = useState(true);
  const [pendingQueue, setPendingQueue] = useState([]);
  const [syncing, setSyncing] = useState(false);

  const flushingRef = useRef(false);
  const callbacksRef = useRef({ onOrderSynced, onOrderDropped });

  useEffect(() => {
    callbacksRef.current = { onOrderSynced, onOrderDropped };
  }, [onOrderSynced, onOrderDropped]);

  const flushQueue = useCallback(async () => {
    if (flushingRef.current) return { synced: 0, dropped: 0 };

    const queue = await getQueuedActions();
    if (!queue.length) return { synced: 0, dropped: 0 };

    flushingRef.current = true;
    setSyncing(true);

    let synced = 0;
    let dropped = 0;

    try {
      for (const item of queue) {
        if (item.type !== 'JOIN_POOL') continue;

        try {
          const result = await poolApi.joinPool(
            item.poolId,
            item.quantityWeight,
            item.idempotencyKey
          );
          await removeQueuedAction(item.idempotencyKey);
          synced += 1;
          callbacksRef.current.onOrderSynced?.({ item, result });
        } catch (err) {
          // Stop flushing if connectivity dropped again or server hit transient 5xx
          if (isLikelyNetworkFailure(err) || (err.status && err.status >= 500)) {
            await recordQueueAttemptError(item.idempotencyKey, err.message);
            break;
          }

          // Deterministic 4xx (e.g., pool closed or cap reached): drop so FIFO queue does not stall
          await removeQueuedAction(item.idempotencyKey);
          dropped += 1;
          callbacksRef.current.onOrderDropped?.({ item, error: err });
        }
      }
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }

    return { synced, dropped };
  }, []);

  useEffect(() => {
    let mounted = true;

    getQueuedActions().then((items) => {
      if (mounted) setPendingQueue(items);
    });

    const unsubQueue = subscribeQueueChanges((nextQueue) => {
      if (mounted) setPendingQueue(nextQueue);
    });

    const unsubNet = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      if (mounted) setIsOnline(online);
      if (online) {
        flushQueue();
      }
    });

    return () => {
      mounted = false;
      unsubQueue();
      unsubNet();
    };
  }, [flushQueue]);

  return {
    isOnline,
    pendingQueue,
    pendingCount: pendingQueue.length,
    syncing,
    flushQueue,
  };
}
