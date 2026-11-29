const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { app } = require('../src/server');
const { signToken } = require('../src/utils/auth');
const { evaluateTierTransition } = require('../src/utils/tierPricing');
const { joinOrderPool } = require('../src/services/poolJoin.service');

/**
 * In-memory PostgreSQL SELECT ... FOR UPDATE simulator.
 * Enforces strict row-level mutex serialization across concurrent Prisma $transaction calls
 * so we can verify zero lost updates and exact capacity caps under 20 parallel joins.
 */
function createRowLockedMockDb({ maxCapacity = 100, initialWeight = 0 } = {}) {
  const poolState = {
    id: 'pool-kothrud-onions',
    commodityId: 'comm-onions',
    hubLocality: 'Kothrud',
    centerLatitude: 18.5074,
    centerLongitude: 73.8077,
    radiusMeters: 3000,
    currentWeight: initialWeight,
    moqWeight: 50,
    maxCapacity,
    currentUnitPrice: 42,
    status: 'OPEN',
    cutoffAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
  };

  const commodityState = {
    id: 'comm-onions',
    name: 'Nashik Red Onions',
    unit: 'kg',
    retailPrice: 42,
    tiers: [
      { id: 't1', tierName: 'Tier 1 (MOQ)', minWeight: 50, unitPrice: 34 },
      { id: 't2', tierName: 'Tier 2 (Bulk)', minWeight: 100, unitPrice: 29 },
    ],
    wholesaler: { id: 'w1', businessName: 'Gultekdi Agro', rating: 4.8 },
  };

  const kitchens = new Map([
    [
      'kitchen-1',
      {
        id: 'kitchen-1',
        name: 'SpiceRoute',
        locality: 'Kothrud',
        latitude: 18.5081,
        longitude: 73.809,
      },
    ],
    [
      'kitchen-far',
      {
        id: 'kitchen-far',
        name: 'Baner Outpost',
        locality: 'Baner',
        latitude: 18.559,
        longitude: 73.7868,
      },
    ],
  ]);

  const subOrders = [];
  let lockTail = Promise.resolve();

  function acquireRowLock() {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const waitForTurn = lockTail;
    lockTail = lockTail.then(() => gate);
    return waitForTurn.then(() => release);
  }

  return {
    poolState,
    subOrders,
    async $transaction(callback) {
      let releaseLock = null;
      const tx = {
        subOrder: {
          async findUnique({ where }) {
            const match = subOrders.find((s) => s.idempotencyKey === where.idempotencyKey);
            if (!match) return null;
            return { ...match, pool: { ...poolState, commodity: commodityState } };
          },
          async create({ data }) {
            // Simulate async DB write jitter to expose race conditions if lock were absent
            await new Promise((r) => setTimeout(r, 2));
            const record = { id: `sub_${subOrders.length + 1}`, ...data };
            subOrders.push(record);
            return record;
          },
          async count({ where }) {
            return subOrders.filter((s) => s.poolId === where.poolId).length;
          },
        },
        async $queryRaw() {
          releaseLock = await acquireRowLock();
          return [{ ...poolState }];
        },
        kitchen: {
          async findUnique({ where }) {
            return kitchens.get(where.id) || null;
          },
        },
        commodity: {
          async findUnique() {
            return commodityState;
          },
        },
        orderPool: {
          async update({ data }) {
            poolState.currentWeight = data.currentWeight;
            poolState.currentUnitPrice = data.currentUnitPrice;
            return { ...poolState, commodity: commodityState };
          },
        },
      };

      try {
        return await callback(tx);
      } finally {
        if (releaseLock) releaseLock();
      }
    },
  };
}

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

describe('Concurrent Pool Join & Row-Lock Serialization Tests', () => {
  it('serializes 20 parallel 10kg joins into a 100kg pool with zero lost updates or overselling', async () => {
    const mockDb = createRowLockedMockDb({ maxCapacity: 100, initialWeight: 0 });

    const attempts = Array.from({ length: 20 }, (_, idx) =>
      joinOrderPool(
        {
          poolId: 'pool-kothrud-onions',
          kitchenId: 'kitchen-1',
          quantityWeight: 10,
          idempotencyKey: `concurrent_req_${idx + 1}`,
        },
        { db: mockDb }
      )
    );

    const results = await Promise.allSettled(attempts);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    assert.equal(fulfilled.length, 10);
    assert.equal(rejected.length, 10);
    assert.equal(mockDb.poolState.currentWeight, 100);
    assert.equal(mockDb.poolState.currentUnitPrice, 29);
    assert.equal(mockDb.subOrders.length, 10);

    for (const fail of rejected) {
      assert.equal(fail.reason.statusCode, 409);
      assert.equal(fail.reason.details.code, 'POOL_CAPACITY_EXCEEDED');
    }

    const upgradedCalls = fulfilled.filter((r) => r.value.tierTransition.tierUpgraded);
    assert.equal(upgradedCalls.length, 2, 'Expected exactly 2 tier unlock events (50kg & 100kg)');
  });

  it('replays duplicate idempotency keys safely without double-incrementing weight', async () => {
    const mockDb = createRowLockedMockDb({ maxCapacity: 100, initialWeight: 20 });

    const first = await joinOrderPool(
      {
        poolId: 'pool-kothrud-onions',
        kitchenId: 'kitchen-1',
        quantityWeight: 30,
        idempotencyKey: 'retry-key-abc-123',
      },
      { db: mockDb }
    );

    const second = await joinOrderPool(
      {
        poolId: 'pool-kothrud-onions',
        kitchenId: 'kitchen-1',
        quantityWeight: 30,
        idempotencyKey: 'retry-key-abc-123',
      },
      { db: mockDb }
    );

    assert.equal(first.replayed, false);
    assert.equal(first.tierTransition.tierUpgraded, true);
    assert.equal(second.replayed, true);
    assert.equal(second.subOrder.id, first.subOrder.id);
    assert.equal(mockDb.poolState.currentWeight, 50);
  });

  it('rejects kitchens outside the 3km delivery cluster radius with 400', async () => {
    const mockDb = createRowLockedMockDb({ maxCapacity: 100, initialWeight: 0 });

    await assert.rejects(
      () =>
        joinOrderPool(
          {
            poolId: 'pool-kothrud-onions',
            kitchenId: 'kitchen-far',
            quantityWeight: 10,
            idempotencyKey: 'far-kitchen-req-1',
          },
          { db: mockDb }
        ),
      (err) => err.statusCode === 400 && err.details.code === 'OUT_OF_RADIUS'
    );
  });

  it('detects dynamic tier upgrades and price drops accurately', () => {
    const tiers = [
      { tierName: 'Tier 1 (MOQ)', minWeight: 50, unitPrice: 34 },
      { tierName: 'Tier 2 (Bulk)', minWeight: 100, unitPrice: 29 },
    ];
    const transition = evaluateTierTransition(42, tiers, 45, 55);
    assert.equal(transition.tierUpgraded, true);
    assert.equal(transition.previousUnitPrice, 42);
    assert.equal(transition.newUnitPrice, 34);
    assert.equal(transition.priceDropPerUnit, 8);
  });
});

describe('Join Pool HTTP Guard Validation', () => {
  it('POST /api/pools/:poolId/join rejects missing x-idempotency-key header with 400', async () => {
    const token = signToken({
      id: 'kitchen-1',
      email: 'spiceroute@cloudpool.dev',
      role: 'KITCHEN_OWNER',
    });

    const res = await fetch(`${baseUrl}/api/pools/pool-123/join`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ quantityWeight: 10 }),
    });

    const body = await res.json();
    assert.equal(res.status, 400);
    assert.match(body.error, /x-idempotency-key/i);
  });
});
