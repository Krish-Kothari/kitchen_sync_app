const cron = require('node-cron');
const prisma = require('../config/prisma');
const { resolveTierPrice } = require('../utils/tierPricing');
const { getHubRoomKey } = require('../utils/geo');
const { POOL_EVENTS, poolEventBus } = require('../events/poolEvents');
const { shouldExpandPool, expandPoolRadius } = require('../services/poolExpansion.service');
const { generateConsolidatedPO } = require('../services/poGenerator.service');
const { settleRetroactiveInvoices } = require('../services/invoice.service');
const { buildMilkRunRoute } = require('../services/routing.service');

let cronTask = null;
let isSweepRunning = false;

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
      const hubRoomKey = getHubRoomKey(pool.centerLatitude, pool.centerLongitude);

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

        const invoiceLedger = await settleRetroactiveInvoices(tx, {
          pool,
          subOrders: pool.subOrders,
          finalUnitPrice: pricing.unitPrice,
        });

        const milkRunRoute = buildMilkRunRoute({
          wholesaler: pool.commodity.wholesaler,
          subOrders: pool.subOrders,
        });

        const consolidatedPO = await generateConsolidatedPO(tx, {
          pool,
          totalWeight: effectiveWeight,
          finalUnitPrice: pricing.unitPrice,
          routeWaypoints: milkRunRoute,
          now,
        });

        return {
          action: 'CONFIRMED',
          pool: { ...pool, ...updatedPool, pricing, consolidatedPO },
          consolidatedPO,
          invoiceLedger,
          milkRunRoute,
          hubRoomKey,
          meta: {
            poNumber: consolidatedPO.poNumber,
            finalUnitPrice: pricing.unitPrice,
            activeTierName: pricing.activeTierName,
            totalWeight: effectiveWeight,
            totalCost: consolidatedPO.totalCost,
            totalSavings: invoiceLedger.totals.totalSavings,
            deliveryStops: milkRunRoute.stops.length,
            estimatedDurationMinutes: milkRunRoute.estimatedDurationMinutes,
          },
        };
      }

      if (shouldExpandPool(pool, effectiveWeight)) {
        const expansion = await expandPoolRadius(tx, pool, { now });
        return {
          action: 'EXTENDED',
          pool: { ...pool, ...expansion.updatedPool },
          hubRoomKey,
          meta: {
            previousRadius: expansion.previousRadius,
            newRadius: expansion.newRadius,
            newCutoffAt: expansion.newCutoffAt,
            graceMinutes: expansion.graceMinutes,
            weightRemainingForMoq: Number(
              Math.max(0, Number(pool.moqWeight) - effectiveWeight).toFixed(2)
            ),
            newlyReachableKitchensCount: expansion.newlyReachableKitchens.length,
            newlyReachableKitchens: expansion.newlyReachableKitchens,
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
        hubRoomKey,
        meta: {
          reason: pool.extendedOnce ? 'UNDER_MOQ_AFTER_EXPANSION' : 'UNDER_MOQ_BELOW_THRESHOLD',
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
  } else if (outcome.action === 'EXTENDED') {
    eventBus.emit(POOL_EVENTS.EXTENDED, {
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
