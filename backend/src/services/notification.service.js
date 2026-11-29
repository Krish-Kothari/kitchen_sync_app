const { Expo } = require('expo-server-sdk');
const prisma = require('../config/prisma');
const { POOL_EVENTS, poolEventBus } = require('../events/poolEvents');

const defaultExpoClient = new Expo();

function isValidPushToken(token) {
  return typeof token === 'string' && Expo.isExpoPushToken(token);
}

/**
 * Sends batched Expo push notifications safely, skipping malformed tokens
 * and chunking payloads per Expo Push API limits.
 */
async function sendExpoPushMessages(messages = [], { expoClient = defaultExpoClient } = {}) {
  const validMessages = [];
  const seenKey = new Set();

  for (const msg of messages) {
    if (!msg || !isValidPushToken(msg.to)) continue;
    const dedupeKey = `${msg.to}:${msg.title}:${msg.body}`;
    if (seenKey.has(dedupeKey)) continue;
    seenKey.add(dedupeKey);

    validMessages.push({
      to: msg.to,
      sound: 'default',
      title: msg.title,
      body: msg.body,
      channelId: 'pool-alerts',
      data: msg.data || {},
    });
  }

  if (validMessages.length === 0) {
    return { sentCount: 0, tickets: [] };
  }

  const chunks = expoClient.chunkPushNotifications(validMessages);
  const tickets = [];

  for (const chunk of chunks) {
    try {
      const chunkTickets = await expoClient.sendPushNotificationsAsync(chunk);
      tickets.push(...chunkTickets);
    } catch (err) {
      console.error('[push] Failed sending Expo push chunk:', err.message);
    }
  }

  return { sentCount: validMessages.length, tickets };
}

function collectParticipantTokens(pool) {
  const tokens = new Set();
  for (const subOrder of pool?.subOrders || []) {
    const token = subOrder?.kitchen?.expoPushToken;
    if (isValidPushToken(token)) {
      tokens.add(token);
    }
  }
  return Array.from(tokens);
}

async function resolveParticipantTokensFromDb(db, poolId) {
  if (!db?.subOrder || typeof db.subOrder.findMany !== 'function') return [];
  const rows = await db.subOrder.findMany({
    where: { poolId, status: { not: 'CANCELLED' } },
    include: { kitchen: { select: { expoPushToken: true } } },
  });

  const tokens = new Set();
  for (const row of rows) {
    if (isValidPushToken(row.kitchen?.expoPushToken)) {
      tokens.add(row.kitchen.expoPushToken);
    }
  }
  return Array.from(tokens);
}

/**
 * Subscribes to domain pool lifecycle events and dispatches targeted Expo Push Alerts
 * for tier unlocks, pool confirmations, 3km->5km grace expansions, and cancellations.
 */
function attachNotificationListeners(
  eventBus = poolEventBus,
  { db = prisma, sender = sendExpoPushMessages } = {}
) {
  const onConfirmed = async ({ pool, meta }) => {
    if (!pool) return;
    const tokens = collectParticipantTokens(pool);
    const unit = pool.commodity?.unit || 'kg';
    const finalRate = meta?.finalUnitPrice ?? pool.currentUnitPrice;
    const poNumber = meta?.poNumber || pool.consolidatedPO?.poNumber || 'Confirmed';

    const messages = tokens.map((to) => ({
      to,
      title: `Pool Locked: ${pool.commodity?.name || 'Wholesale Order'}`,
      body: `Rate locked at ₹${finalRate}/${unit} (${poNumber}). Milk-run delivery is being scheduled.`,
      data: {
        screen: 'Orders',
        poolId: pool.id,
        event: 'POOL_CONFIRMED',
      },
    }));

    await sender(messages);
  };

  const onExtended = async ({ pool, meta }) => {
    if (!pool) return;
    const unit = pool.commodity?.unit || 'kg';
    const remaining = meta?.weightRemainingForMoq ?? '';
    const messages = [];

    // 1. Alert existing kitchens that the cutoff was extended by 30 minutes
    for (const to of collectParticipantTokens(pool)) {
      messages.push({
        to,
        title: `30-Min Grace Window: ${pool.commodity?.name}`,
        body: `Pool radius expanded to 5 km to gather the final ${remaining} ${unit} needed for wholesale MOQ.`,
        data: {
          screen: 'PoolMap',
          poolId: pool.id,
          event: 'POOL_EXTENDED',
        },
      });
    }

    // 2. Invite newly reachable kitchens in the 3 km - 5 km outer ring
    for (const k of meta?.newlyReachableKitchens || []) {
      if (!isValidPushToken(k.expoPushToken)) continue;
      messages.push({
        to: k.expoPushToken,
        title: `Near-MOQ Mandi Pool in ${pool.hubLocality}`,
        body: `${pool.commodity?.name} needs only ${remaining} ${unit} more in the next 30 min to lock bulk pricing.`,
        data: {
          screen: 'PoolMap',
          poolId: pool.id,
          event: 'POOL_OUTER_RING_INVITE',
        },
      });
    }

    await sender(messages);
  };

  const onCancelled = async ({ pool }) => {
    if (!pool) return;
    const tokens = collectParticipantTokens(pool);
    const messages = tokens.map((to) => ({
      to,
      title: `Pool Cancelled: ${pool.commodity?.name}`,
      body: `The ${pool.hubLocality} pool did not reach wholesale MOQ. No charges were applied.`,
      data: {
        screen: 'Catalog',
        poolId: pool.id,
        event: 'POOL_CANCELLED',
      },
    }));

    await sender(messages);
  };

  const onUpdated = async ({ pool, tierTransition }) => {
    if (!pool || !tierTransition?.tierUpgraded) return;
    const tokens = await resolveParticipantTokensFromDb(db, pool.id);
    const unit = pool.commodity?.unit || 'kg';

    const messages = tokens.map((to) => ({
      to,
      title: `${tierTransition.newTierName} Unlocked!`,
      body: `${pool.commodity?.name} dropped by ₹${tierTransition.priceDropPerUnit}/${unit} to ₹${tierTransition.newUnitPrice}/${unit}.`,
      data: {
        screen: 'Orders',
        poolId: pool.id,
        event: 'TIER_UNLOCKED',
      },
    }));

    await sender(messages);
  };

  eventBus.on(POOL_EVENTS.CONFIRMED, onConfirmed);
  eventBus.on(POOL_EVENTS.EXTENDED, onExtended);
  eventBus.on(POOL_EVENTS.CANCELLED, onCancelled);
  eventBus.on(POOL_EVENTS.UPDATED, onUpdated);

  return () => {
    eventBus.off(POOL_EVENTS.CONFIRMED, onConfirmed);
    eventBus.off(POOL_EVENTS.EXTENDED, onExtended);
    eventBus.off(POOL_EVENTS.CANCELLED, onCancelled);
    eventBus.off(POOL_EVENTS.UPDATED, onUpdated);
  };
}

module.exports = {
  isValidPushToken,
  sendExpoPushMessages,
  attachNotificationListeners,
};
