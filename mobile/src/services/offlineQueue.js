import AsyncStorage from '@react-native-async-storage/async-storage';

export const OFFLINE_QUEUE_KEY = '@cloudpool_offline_join_queue';

const listeners = new Set();

function notifyListeners(queue) {
  for (const fn of listeners) {
    try {
      fn(queue);
    } catch (_err) {
      // Ignore subscriber errors to keep queue state healthy
    }
  }
}

export function subscribeQueueChanges(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isLikelyNetworkFailure(error) {
  if (!error) return false;
  if (error.status === 0) return true;
  const msg = String(error.message || '').toLowerCase();
  return (
    msg.includes('network error') ||
    msg.includes('timeout') ||
    msg.includes('failed to fetch') ||
    msg.includes('network request failed')
  );
}

export async function getQueuedActions() {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_err) {
    return [];
  }
}

async function saveQueue(queue) {
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  notifyListeners(queue);
  return queue;
}

/**
 * Enqueues a micro-order pool join with its client-generated UUID idempotency key.
 * Deduplicates by idempotencyKey so repeated offline taps never create duplicate entries.
 */
export async function enqueuePoolJoin({
  poolId,
  commodityName,
  hubLocality,
  unit = 'kg',
  quantityWeight,
  idempotencyKey,
}) {
  const queue = await getQueuedActions();
  if (queue.some((item) => item.idempotencyKey === idempotencyKey)) {
    return queue;
  }

  const entry = {
    type: 'JOIN_POOL',
    poolId,
    commodityName: commodityName || 'Wholesale Item',
    hubLocality: hubLocality || 'Local Hub',
    unit,
    quantityWeight: Number(quantityWeight),
    idempotencyKey,
    queuedAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
  };

  return saveQueue([...queue, entry]);
}

export async function removeQueuedAction(idempotencyKey) {
  const queue = await getQueuedActions();
  const next = queue.filter((item) => item.idempotencyKey !== idempotencyKey);
  return saveQueue(next);
}

export async function recordQueueAttemptError(idempotencyKey, errorMessage) {
  const queue = await getQueuedActions();
  const next = queue.map((item) =>
    item.idempotencyKey === idempotencyKey
      ? {
          ...item,
          attempts: Number(item.attempts || 0) + 1,
          lastError: String(errorMessage || 'Retry pending'),
        }
      : item
  );
  return saveQueue(next);
}

export async function clearOfflineQueue() {
  return saveQueue([]);
}
