const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { POOL_EVENTS } = require('../src/events/poolEvents');
const { evaluateExpiringPools } = require('../src/workers/poolFinalizer.worker');
const { buildMilkRunRoute } = require('../src/services/routing.service');

function createFinalizerMockDb(initialPool, allKitchens = []) {
  const pool = structuredClone(initialPool);
  const subOrders = pool.subOrders;
  let consolidatedPO = null;

  return {
    state: {
      pool,
      subOrders,
      getConsolidatedPO: () => consolidatedPO,
    },
    orderPool: {
      async findMany({ where }) {
        const statuses = where.status.in;
        const due = pool.cutoffAt <= where.cutoffAt.lte;
        return statuses.includes(pool.status) && due ? [{ id: pool.id }] : [];
      },
    },
    async $transaction(callback) {
      const tx = {
        async $queryRaw(strings) {
          const sql = strings.join(' ');
          if (sql.includes('FROM "OrderPool"')) {
            return [{ id: pool.id, status: pool.status, cutoffAt: pool.cutoffAt }];
          }
          // Force fallback to JS Haversine in unit tests for Kitchen ring discovery
          throw new Error('PostGIS not loaded in unit mock');
        },
        orderPool: {
          async findUnique() {
            return pool;
          },
          async update({ data }) {
            Object.assign(pool, data);
            return pool;
          },
        },
        subOrder: {
          async update({ where, data }) {
            const match = subOrders.find((s) => s.id === where.id);
            if (match) Object.assign(match, data);
            return match;
          },
          async updateMany({ data }) {
            let count = 0;
            for (const s of subOrders) {
              if (s.status !== 'CANCELLED') {
                Object.assign(s, data);
                count += 1;
              }
            }
            return { count };
          },
        },
        consolidatedPO: {
          async findUnique() {
            return consolidatedPO;
          },
          async create({ data }) {
            consolidatedPO = { id: 'po-1', ...data };
            return consolidatedPO;
          },
        },
        kitchen: {
          async findMany() {
            return allKitchens;
          },
        },
      };

      return callback(tx);
    },
  };
}

const SAMPLE_WHOLESALER = {
  id: 'wh-gultekdi',
  businessName: 'Gultekdi Agro Wholesale Co.',
  mandiAddress: 'Market Yard, Gultekdi, Pune',
  latitude: 18.4917,
  longitude: 73.8732,
};

const SAMPLE_COMMODITY = {
  id: 'comm-onions',
  wholesalerId: 'wh-gultekdi',
  name: 'Nashik Red Onions (Grade A)',
  unit: 'kg',
  retailPrice: 42,
  wholesaler: SAMPLE_WHOLESALER,
  tiers: [
    { tierName: 'Tier 1 (MOQ)', minWeight: 50, unitPrice: 34 },
    { tierName: 'Tier 2 (Bulk)', minWeight: 100, unitPrice: 29 },
    { tierName: 'Tier 3 (Mandi)', minWeight: 200, unitPrice: 25 },
  ],
};

describe('Pool Finalizer Lifecycle, Auto-Expansion & Retroactive Settlement Tests', () => {
  it('confirms MOQ-met pool, applies Tier 3 rate retroactively, generates PO, and plans milk-run route', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const bus = new EventEmitter();
    const emitted = [];
    bus.on(POOL_EVENTS.CONFIRMED, (payload) => emitted.push(payload));

    const mockDb = createFinalizerMockDb({
      id: 'pool-confirm-1',
      commodityId: 'comm-onions',
      hubLocality: 'Kothrud',
      centerLatitude: 18.5074,
      centerLongitude: 73.8077,
      radiusMeters: 3000,
      currentWeight: 210,
      moqWeight: 50,
      maxCapacity: 300,
      currentUnitPrice: 25,
      status: 'OPEN',
      extendedOnce: false,
      cutoffAt: new Date(now.getTime() - 60_000),
      commodity: SAMPLE_COMMODITY,
      subOrders: [
        {
          id: 'sub-early',
          kitchenId: 'k-kothrud',
          quantityWeight: 30,
          unitPriceLocked: null,
          totalAmount: 1260, // Initially pledged at ₹42 retail
          savingsAmount: 0,
          deliveryQrCode: 'qr-early',
          status: 'PLEDGED',
          kitchen: {
            id: 'k-kothrud',
            name: 'SpiceRoute',
            locality: 'Kothrud',
            address: 'Paud Rd',
            latitude: 18.5074,
            longitude: 73.8077,
          },
        },
        {
          id: 'sub-bulk',
          kitchenId: 'k-erandwane',
          quantityWeight: 180,
          unitPriceLocked: null,
          totalAmount: 4500,
          savingsAmount: 3060,
          deliveryQrCode: 'qr-bulk',
          status: 'PLEDGED',
          kitchen: {
            id: 'k-erandwane',
            name: 'Wok & Bowl',
            locality: 'Erandwane',
            address: 'Law College Rd',
            latitude: 18.5118,
            longitude: 73.8286,
          },
        },
      ],
    });

    const [outcome] = await evaluateExpiringPools({ db: mockDb, eventBus: bus, now });

    assert.equal(outcome.action, 'CONFIRMED');
    assert.equal(mockDb.state.pool.status, 'CONFIRMED');
    assert.equal(emitted.length, 1);

    // Early joiner retroactively drops from ₹42/kg -> ₹25/kg (30 * 25 = 750, savings = 510)
    const earlyOrder = mockDb.state.subOrders.find((s) => s.id === 'sub-early');
    assert.equal(earlyOrder.status, 'LOCKED');
    assert.equal(earlyOrder.unitPriceLocked, 25);
    assert.equal(earlyOrder.totalAmount, 750);
    assert.equal(earlyOrder.savingsAmount, 510);

    // Single Consolidated PO matches total cluster volume and cost
    const po = mockDb.state.getConsolidatedPO();
    assert.ok(po.poNumber.startsWith('PO-20261129-KOTH-'));
    assert.equal(po.totalWeight, 210);
    assert.equal(po.finalUnitPrice, 25);
    assert.equal(po.totalCost, 5250);

    // Milk-run visits Erandwane first (closer to Gultekdi Mandi) then Kothrud
    assert.equal(po.routeWaypoints.stops.length, 2);
    assert.equal(po.routeWaypoints.stops[0].kitchenId, 'k-erandwane');
    assert.equal(po.routeWaypoints.stops[1].kitchenId, 'k-kothrud');
  });

  it('auto-expands a near-MOQ pool (80% filled) from 3 km to 5 km for a 30-min grace window', async () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const bus = new EventEmitter();
    const emitted = [];
    bus.on(POOL_EVENTS.EXTENDED, (payload) => emitted.push(payload));

    const outerRingKitchen = {
      id: 'k-bavdhan',
      name: 'Bavdhan Kitchen',
      locality: 'Bavdhan',
      latitude: 18.5135,
      longitude: 73.7705, // ~3.98 km from Kothrud center
      expoPushToken: 'ExponentPushToken[outer]',
    };

    const mockDb = createFinalizerMockDb(
      {
        id: 'pool-expand-1',
        commodityId: 'comm-onions',
        hubLocality: 'Kothrud',
        centerLatitude: 18.5074,
        centerLongitude: 73.8077,
        radiusMeters: 3000,
        currentWeight: 40,
        moqWeight: 50,
        maxCapacity: 300,
        currentUnitPrice: 42,
        status: 'OPEN',
        extendedOnce: false,
        cutoffAt: new Date(now.getTime() - 10_000),
        commodity: SAMPLE_COMMODITY,
        subOrders: [
          {
            id: 'sub-1',
            kitchenId: 'k-kothrud',
            quantityWeight: 40,
            status: 'PLEDGED',
          },
        ],
      },
      [outerRingKitchen]
    );

    const [outcome] = await evaluateExpiringPools({ db: mockDb, eventBus: bus, now });

    assert.equal(outcome.action, 'EXTENDED');
    assert.equal(mockDb.state.pool.status, 'EXTENDED');
    assert.equal(mockDb.state.pool.radiusMeters, 5000);
    assert.equal(mockDb.state.pool.extendedOnce, true);
    assert.equal(mockDb.state.pool.cutoffAt.getTime(), now.getTime() + 30 * 60 * 1000);
    assert.equal(outcome.meta.newlyReachableKitchensCount, 1);
    assert.equal(emitted.length, 1);
  });

  it('cancels pool cleanly when already extended once and still below MOQ', async () => {
    const now = new Date('2026-11-29T12:35:00.000Z');
    const bus = new EventEmitter();
    const cancelledEvents = [];
    bus.on(POOL_EVENTS.CANCELLED, (payload) => cancelledEvents.push(payload));

    const mockDb = createFinalizerMockDb({
      id: 'pool-cancel-1',
      commodityId: 'comm-onions',
      hubLocality: 'Kothrud',
      centerLatitude: 18.5074,
      centerLongitude: 73.8077,
      radiusMeters: 5000,
      currentWeight: 42,
      moqWeight: 50,
      maxCapacity: 300,
      currentUnitPrice: 42,
      status: 'EXTENDED',
      extendedOnce: true,
      cutoffAt: new Date(now.getTime() - 5_000),
      commodity: SAMPLE_COMMODITY,
      subOrders: [
        { id: 'sub-c1', kitchenId: 'k-1', quantityWeight: 22, status: 'PLEDGED' },
        { id: 'sub-c2', kitchenId: 'k-2', quantityWeight: 20, status: 'PLEDGED' },
      ],
    });

    const [outcome] = await evaluateExpiringPools({ db: mockDb, eventBus: bus, now });

    assert.equal(outcome.action, 'CANCELLED');
    assert.equal(mockDb.state.pool.status, 'CANCELLED');
    assert.equal(
      mockDb.state.subOrders.every((s) => s.status === 'CANCELLED'),
      true
    );
    assert.equal(outcome.meta.reason, 'UNDER_MOQ_AFTER_EXPANSION');
    assert.equal(cancelledEvents.length, 1);
  });

  it('aggregates multiple sub-orders from the same kitchen into one milk-run delivery stop', () => {
    const route = buildMilkRunRoute({
      wholesaler: SAMPLE_WHOLESALER,
      subOrders: [
        {
          id: 's1',
          quantityWeight: 10,
          deliveryQrCode: 'qr-1',
          kitchen: {
            id: 'k-1',
            name: 'TandoorBox',
            locality: 'Karve Nagar',
            address: 'Lane 4',
            latitude: 18.4962,
            longitude: 73.8165,
          },
        },
        {
          id: 's2',
          quantityWeight: 15,
          deliveryQrCode: 'qr-2',
          kitchen: {
            id: 'k-1',
            name: 'TandoorBox',
            locality: 'Karve Nagar',
            address: 'Lane 4',
            latitude: 18.4962,
            longitude: 73.8165,
          },
        },
      ],
    });

    assert.equal(route.stops.length, 1);
    assert.equal(route.stops[0].totalWeight, 25);
    assert.deepEqual(route.stops[0].qrCodes, ['qr-1', 'qr-2']);
    assert.ok(route.totalDistanceMeters > 5000);
  });
});
