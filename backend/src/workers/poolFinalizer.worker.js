const cron = require('node-cron');
const prisma = require('../config/prisma');
const { resolveTierPrice } = require('../utils/tierPricing');
const { getHubRoomKey } = require('../utils/geo');
const { POOL_EVENTS, poolEventBus } = require('../events/poolEvents');

let cronTask = null;
let isSweepRunning = false;

/**
 * Evaluates a single expired OrderPool inside a row-locked transaction.
 * Uses FOR UPDATE SKIP LOCKED so overlapping cron ticks never double-process a pool.
 */
async function finalizeSinglePool(
  poolId,
  { db = prisma, eventBus = poolEventBus, now = new Date() } = {}
) {
  const outcome = await db.$transaction(
    async (tx) => {
      const lockedRows = await tx.$queryRaw`
        SELECT id, status, "cutoffAt"
        FROM "OrderPool"
        WHERE id = ${poolId}
        FOR UPDATE SKIP LOCKED;
      `;

      const locked = lockedRows && lockedRows[0];
      if (!locked) {
        return { action: 'SKIPPED_LOCKED', poolId };
      }

      const isProcessable = locked.status === 'OPEN' || locked.status === 'EXTENDED';
      if (!isProcessable || new Date(locked.cutoffAt) > now) {
        return { action: 'SKIPPED_NOT_DUE', poolId };
      }

      const pool = await tx.orderPool.findUnique({
        where: { id: poolId },
        include: {
          commodity: {
            include: {
              tiers: { orderBy: { minWeight: 'asc' } },
              wholesaler: true,
            },
          },
          subOrders: {
            where: { status: { not: 'CANCELLED' } },
            include: {
              kitchen: {
                select: {
                  id: true,
                  name: true,
                  locality: true,
                  address: true,
                  latitude: true,
                  longitude: true,
                  expoPushToken: true,
                },
              },
            },
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      if (!pool) {
        return { action: 'SKIPPED_MISSING', poolId };
      }

      const activeWeight = Number(
        pool.subOrders
          .reduce((sum, order) => sum + Number(order.quantityWeight || 0), 0)
          .toFixed(2)
      );
      const effectiveWeight = Math.max(activeWeight, Number(pool.currentWeight || 0));

      if (effectiveWeight >= Number(pool.moqWeight)) {
        const pricing = resolveTierPrice(
          pool.commodity.retailPrice,
          pool.commodity.tiers,
          effectiveWeight
        );

        const updatedPool = await tx.orderPool.update({
          where: { id: pool.id },
          data: {
            status: 'CONFIRMED',
            currentWeight: effectiveWeight,
            currentUnitPrice: pricing.unitPrice,
          },
        });

        await tx.subOrder.updateMany({
          where: { poolId: pool.id, status: 'PLEDGED' },
          data: {
            status: 'LOCKED',
            unitPriceLocked: pricing.unitPrice,
          },
        });

        return {
          action: 'CONFIRMED',
          pool: { ...pool, ...updatedPool, pricing },
          hubRoomKey: getHubRoomKey(pool.centerLatitude, pool.centerLongitude),
          meta: {
            finalUnitPrice: pricing.unitPrice,
            activeTierName: pricing.activeTierName,
            totalWeight: effectiveWeight,
          },
        };
      }

      const cancelledPool = await tx.orderPool.update({
        where: { id: pool.id },
        data: { status: 'CANCELLED' },
      });

      await tx.subOrder.updateMany({
        where: { poolId: pool.id, status: { not: 'CANCELLED' } },
        data: { status: 'CANCELLED' },
      });

      return {
        action: 'CANCELLED',
        pool: { ...pool, ...cancelledPool },
        hubRoomKey: getHubRoomKey(pool.centerLatitude, pool.centerLongitude),
        meta: {
          reason: 'UNDER_MOQ_AT_CUTOFF',
          finalWeight: effectiveWeight,
          moqWeight: Number(pool.moqWeight),
        },
      };
    },
    { maxWait: 5000, timeout: 15000 }
  );

  if (outcome.action === 'CONFIRMED') {
    eventBus.emit(POOL_EVENTS.CONFIRMED, {
      hubRoomKey: outcome.hubRoomKey,
      pool: outcome.pool,
      meta: outcome.meta,
    });
  } else if (outcome.action === 'CANCELLED') {
    eventBus.emit(POOL_EVENTS.CANCELLED, {
      hubRoomKey: outcome.hubRoomKey,
      pool: outcome.pool,
      meta: outcome.meta,
    });
  }

  return outcome;
}

async function evaluateExpiringPools({
  db = prisma,
  eventBus = poolEventBus,
  now = new Date(),
} = {}) {
  const duePools = await db.orderPool.findMany({
    where: {
      status: { in: ['OPEN', 'EXTENDED'] },
      cutoffAt: { lte: now },
    },
    select: { id: true },
    orderBy: { cutoffAt: 'asc' },
    take: 50,
  });

  const results = [];
  for (const row of duePools) {
    try {
      const outcome = await finalizeSinglePool(row.id, { db, eventBus, now });
      results.push(outcome);
    } catch (err) {
      console.error(`[poolFinalizer] Failed finalizing pool ${row.id}:`, err.message);
      results.push({ action: 'ERROR', poolId: row.id, error: err.message });
    }
  }

  return results;
}

function startPoolFinalizerWorker({ schedule = '* * * * *' } = {}) {
  if (cronTask) return cronTask;

  cronTask = cron.schedule(schedule, async () => {
    if (isSweepRunning) return;
    isSweepRunning = true;
    try {
      const results = await evaluateExpiringPools();
      if (results.length > 0) {
        console.log(`[poolFinalizer] Processed ${results.length} expired pool(s).`);
      }
    } catch (err) {
      console.error('[poolFinalizer] Sweep error:', err.message);
    } finally {
      isSweepRunning = false;
    }
  });

  return cronTask;
}

function stopPoolFinalizerWorker() {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }
}

module.exports = {
  finalizeSinglePool,
  evaluateExpiringPools,
  startPoolFinalizerWorker,
  stopPoolFinalizerWorker,
};
