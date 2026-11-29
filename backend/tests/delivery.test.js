const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { POOL_EVENTS } = require('../src/events/poolEvents');
const { verifyDeliveryHandoff } = require('../src/services/delivery.service');
const {
  sendExpoPushMessages,
  attachNotificationListeners,
} = require('../src/services/notification.service');

function createDeliveryMockDb(initialSubOrders, poolStatus = 'CONFIRMED') {
  const pool = {
    id: 'pool-del-1',
    status: poolStatus,
    currentUnitPrice: 29,
    commodity: { id: 'c1', name: 'Nashik Red Onions', unit: 'kg', retailPrice: 42 },
    consolidatedPO: { id: 'po-1', poNumber: 'PO-20261129-KOTH-DEL1' },
  };

  const subOrders = initialSubOrders.map((s) => ({
    ...s,
    poolId: pool.id,
    pool,
  }));

  return {
    state: { pool, subOrders },
    async $transaction(callback) {
      const tx = {
        subOrder: {
          async findUnique({ where }) {
            return subOrders.find((s) => s.deliveryQrCode === where.deliveryQrCode) || null;
          },
          async update({ where, data }) {
            const match = subOrders.find((s) => s.id === where.id);
            Object.assign(match, data);
            return match;
          },
          async count({ where }) {
            return subOrders.filter(
              (s) => s.poolId === where.poolId && where.status.in.includes(s.status)
            ).length;
          },
        },
        orderPool: {
          async update({ data }) {
            Object.assign(pool, data);
            return pool;
          },
        },
      };
      return callback(tx);
    },
  };
}

describe('QR Delivery Handoff Verification & Auto-Completion Tests', () => {
  it('verifies QR scan, settles invoice, and completes pool once the final drop is delivered', async () => {
    const db = createDeliveryMockDb([
      {
        id: 'sub-1',
        kitchenId: 'k-1',
        deliveryQrCode: 'qr-crate-001',
        quantityWeight: 20,
        unitPriceLocked: 29,
        status: 'LOCKED',
      },
      {
        id: 'sub-2',
        kitchenId: 'k-2',
        deliveryQrCode: 'qr-crate-002',
        quantityWeight: 30,
        unitPriceLocked: 29,
        status: 'OUT_FOR_DELIVERY',
      },
    ]);

    const first = await verifyDeliveryHandoff(
      { qrCode: 'qr-crate-001', requesterId: 'k-1', receivedWeight: 20 },
      { db }
    );

    assert.equal(first.alreadyDelivered, false);
    assert.equal(first.poolCompleted, false);
    assert.equal(first.subOrder.status, 'DELIVERED');
    assert.equal(first.subOrder.totalAmount, 580);
    assert.equal(first.subOrder.savingsAmount, 260);
    assert.equal(db.state.pool.status, 'CONFIRMED');

    const second = await verifyDeliveryHandoff(
      { qrCode: 'qr-crate-002', requesterId: 'k-2', receivedWeight: 29.5 },
      { db }
    );

    assert.equal(second.poolCompleted, true);
    assert.equal(second.weightDiscrepancy, -0.5);
    assert.equal(db.state.pool.status, 'COMPLETED');
  });

  it('rejects weight discrepancies greater than 8% with 422', async () => {
    const db = createDeliveryMockDb([
      {
        id: 'sub-1',
        kitchenId: 'k-1',
        deliveryQrCode: 'qr-short-weight',
        quantityWeight: 25,
        unitPriceLocked: 29,
        status: 'LOCKED',
      },
    ]);

    await assert.rejects(
      () =>
        verifyDeliveryHandoff(
          { qrCode: 'qr-short-weight', requesterId: 'k-1', receivedWeight: 20 },
          { db }
        ),
      (err) => err.statusCode === 422 && err.details.code === 'WEIGHT_MISMATCH'
    );
  });

  it('blocks unauthorized kitchens (403) and unconfirmed PLEDGED orders (409)', async () => {
    const db = createDeliveryMockDb([
      {
        id: 'sub-1',
        kitchenId: 'k-owner',
        deliveryQrCode: 'qr-private',
        quantityWeight: 10,
        status: 'LOCKED',
      },
      {
        id: 'sub-2',
        kitchenId: 'k-owner',
        deliveryQrCode: 'qr-unconfirmed',
        quantityWeight: 10,
        status: 'PLEDGED',
      },
    ]);

    await assert.rejects(
      () => verifyDeliveryHandoff({ qrCode: 'qr-private', requesterId: 'k-intruder' }, { db }),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () => verifyDeliveryHandoff({ qrCode: 'qr-unconfirmed', requesterId: 'k-owner' }, { db }),
      (err) => err.statusCode === 409
    );
  });
});

describe('Expo Push Notification Service & Event Listener Tests', () => {
  it('filters invalid push tokens and deduplicates identical messages before chunking', async () => {
    const sentChunks = [];
    const mockExpo = {
      chunkPushNotifications: (msgs) => [msgs],
      sendPushNotificationsAsync: async (chunk) => {
        sentChunks.push(chunk);
        return chunk.map(() => ({ status: 'ok' }));
      },
    };

    const result = await sendExpoPushMessages(
      [
        { to: 'not-a-valid-token', title: 'Skip', body: 'Bad token' },
        { to: 'ExponentPushToken[abc123]', title: 'Pool Locked', body: 'Rate ₹29/kg' },
        { to: 'ExponentPushToken[abc123]', title: 'Pool Locked', body: 'Rate ₹29/kg' },
      ],
      { expoClient: mockExpo }
    );

    assert.equal(result.sentCount, 1);
    assert.equal(sentChunks[0].length, 1);
  });

  it('dispatches push alerts to outer-ring and participant kitchens on POOL_EVENTS.EXTENDED', async () => {
    const bus = new EventEmitter();
    const captured = [];

    const detach = attachNotificationListeners(bus, {
      sender: async (messages) => {
        captured.push(...messages);
        return { sentCount: messages.length, tickets: [] };
      },
    });

    bus.emit(POOL_EVENTS.EXTENDED, {
      pool: {
        id: 'pool-ext-9',
        hubLocality: 'Kothrud',
        commodity: { name: 'Nashik Red Onions', unit: 'kg' },
        subOrders: [
          { kitchen: { expoPushToken: 'ExponentPushToken[existing1]' } },
        ],
      },
      meta: {
        weightRemainingForMoq: 10,
        newlyReachableKitchens: [
          { expoPushToken: 'ExponentPushToken[outerRing1]' },
          { expoPushToken: 'invalid-token' },
        ],
      },
    });

    await new Promise((r) => setImmediate(r));
    detach();

    assert.equal(captured.length, 2);
    assert.equal(captured[0].to, 'ExponentPushToken[existing1]');
    assert.equal(captured[1].to, 'ExponentPushToken[outerRing1]');
    assert.equal(captured[1].data.event, 'POOL_OUTER_RING_INVITE');
  });
});
