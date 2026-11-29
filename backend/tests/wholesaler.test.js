const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { app } = require('../src/server');
const { signToken } = require('../src/utils/auth');
const { computeKitchenAnalytics } = require('../src/services/analytics.service');
const { dispatchConsolidatedPO } = require('../src/services/wholesaler.service');

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('Kitchen Savings Analytics Aggregation Tests', () => {
  it('computes monthly savings series, average discount %, and top ingredients accurately', () => {
    const now = new Date('2026-11-29T10:00:00.000Z');
    const sampleOrders = [
      {
        status: 'DELIVERED',
        quantityWeight: 40,
        unitPriceLocked: 25,
        deliveredAt: new Date('2026-10-14T08:00:00.000Z'),
        pool: {
          currentWeight: 210,
          commodity: {
            id: 'c-onions',
            name: 'Nashik Red Onions',
            category: 'Vegetables',
            unit: 'kg',
            retailPrice: 42,
            tiers: [{ minWeight: 200, unitPrice: 25 }],
          },
        },
      },
      {
        status: 'LOCKED',
        quantityWeight: 20,
        unitPriceLocked: 124,
        createdAt: new Date('2026-11-20T09:00:00.000Z'),
        pool: {
          currentWeight: 110,
          commodity: {
            id: 'c-oil',
            name: 'Refined Sunflower Oil',
            category: 'Oils',
            unit: 'L',
            retailPrice: 148,
            tiers: [{ minWeight: 100, unitPrice: 124 }],
          },
        },
      },
      {
        status: 'CANCELLED',
        quantityWeight: 50,
        unitPriceLocked: 30,
        createdAt: new Date('2026-11-22T09:00:00.000Z'),
        pool: {
          currentWeight: 50,
          commodity: { id: 'c-ignore', name: 'Ignored', unit: 'kg', retailPrice: 40 },
        },
      },
    ];

    const report = computeKitchenAnalytics(sampleOrders, { monthsBack: 6, now });

    // Onions: 40 * (42-25) = 680; Oil: 20 * (148-124) = 480 -> Total savings = 1160
    assert.equal(report.overview.totalSavings, 1160);
    assert.equal(report.overview.totalWholesaleSpend, 3480);
    assert.equal(report.overview.deliveredOrdersCount, 1);
    assert.equal(report.overview.activeOrdersCount, 1);
    assert.equal(report.monthlySeries.length, 6);
    assert.equal(report.topIngredients[0].commodityId, 'c-onions');
    assert.equal(report.topIngredients[0].savings, 680);
  });
});

describe('Wholesaler Dispatch Portal Service & RBAC Tests', () => {
  it('marks confirmed PO dispatched, updates pool status, and moves LOCKED orders to OUT_FOR_DELIVERY', async () => {
    const poState = {
      id: 'po-dispatch-1',
      poolId: 'pool-1',
      poNumber: 'PO-20261129-KOTH-0001',
      dispatchedAt: null,
      routeWaypoints: null,
      wholesaler: {
        businessName: 'Gultekdi Agro',
        mandiAddress: 'Market Yard',
        latitude: 18.4917,
        longitude: 73.8732,
      },
      pool: {
        id: 'pool-1',
        status: 'CONFIRMED',
        commodity: { name: 'Nashik Red Onions', unit: 'kg' },
        subOrders: [
          {
            id: 'sub-1',
            status: 'LOCKED',
            quantityWeight: 25,
            deliveryQrCode: 'qr-1',
            kitchen: {
              id: 'k1',
              name: 'SpiceRoute',
              locality: 'Kothrud',
              address: 'Paud Rd',
              latitude: 18.5074,
              longitude: 73.8077,
            },
          },
        ],
      },
    };

    const mockDb = {
      async $transaction(cb) {
        const tx = {
          consolidatedPO: {
            async findUnique() {
              return poState;
            },
            async update({ data }) {
              Object.assign(poState, data);
              return poState;
            },
          },
          orderPool: {
            async update({ data }) {
              poState.pool.status = data.status;
              return poState.pool;
            },
          },
          subOrder: {
            async updateMany({ data }) {
              let count = 0;
              for (const s of poState.pool.subOrders) {
                if (s.status === 'LOCKED') {
                  s.status = data.status;
                  count += 1;
                }
              }
              return { count };
            },
          },
        };
        return cb(tx);
      },
    };

    const res = await dispatchConsolidatedPO('po-dispatch-1', { db: mockDb });
    assert.equal(res.alreadyDispatched, false);
    assert.equal(res.updatedSubOrdersCount, 1);
    assert.equal(poState.pool.status, 'DISPATCHED');
    assert.equal(poState.pool.subOrders[0].status, 'OUT_FOR_DELIVERY');
    assert.equal(poState.routeWaypoints.stops.length, 1);
  });

  it('blocks KITCHEN_OWNER tokens from accessing wholesaler dispatch routes with 403', async () => {
    const kitchenToken = signToken({
      id: 'k-1',
      email: 'spiceroute@cloudpool.dev',
      role: 'KITCHEN_OWNER',
    });

    const res = await fetch(`${baseUrl}/api/wholesaler/pos`, {
      headers: { Authorization: `Bearer ${kitchenToken}` },
    });

    assert.equal(res.status, 403);
  });
});
