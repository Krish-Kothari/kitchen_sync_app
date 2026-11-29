const crypto = require('crypto');
const prisma = require('../config/prisma');
const AppError = require('../utils/appError');
const { haversineMeters, getHubRoomKey } = require('../utils/geo');
const { evaluateTierTransition, calculateSubOrderProjection } = require('../utils/tierPricing');
const { isWithinBoundary } = require('./spatial.service');

/**
 * Atomically joins a kitchen's micro-order into an active OrderPool under a
 * PostgreSQL SELECT ... FOR UPDATE row lock and recalculates the unlocked
 * wholesale discount tier for all participants retroactively.
 */
async function joinOrderPool(
  { poolId, kitchenId, quantityWeight, idempotencyKey },
  { db = prisma } = {}
) {
  const weight = Number(quantityWeight);
  if (!Number.isFinite(weight) || weight <= 0) {
    throw new AppError('quantityWeight must be a positive number', 400);
  }

  const normalizedKey =
    typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : `join_${crypto.randomUUID()}`;

  return db.$transaction(
    async (tx) => {
      // 1. Deduplicate if this exact idempotency key already created a sub-order
      const existingSubOrder = await tx.subOrder.findUnique({
        where: { idempotencyKey: normalizedKey },
        include: {
          pool: {
            include: {
              commodity: {
                include: { tiers: { orderBy: { minWeight: 'asc' } } },
              },
            },
          },
        },
      });

      if (existingSubOrder) {
        const pool = existingSubOrder.pool;
        const transition = evaluateTierTransition(
          pool.commodity.retailPrice,
          pool.commodity.tiers,
          pool.currentWeight,
          pool.currentWeight
        );
        return {
          replayed: true,
          subOrder: existingSubOrder,
          pool: {
            ...pool,
            hubRoomKey: getHubRoomKey(pool.centerLatitude, pool.centerLongitude),
            moqReached: Number(pool.currentWeight) >= Number(pool.moqWeight),
            fillPercent: Math.min(
              100,
              Math.round((Number(pool.currentWeight) / Math.max(Number(pool.moqWeight), 1)) * 100)
            ),
            pricing: transition.after,
          },
          tierTransition: {
            tierUpgraded: false,
            previousTierName: transition.before.activeTierName,
            newTierName: transition.after.activeTierName,
            previousUnitPrice: transition.before.unitPrice,
            newUnitPrice: transition.after.unitPrice,
            priceDropPerUnit: 0,
          },
        };
      }

      // 2. Lock the target OrderPool row for the duration of this transaction
      const lockedRows = await tx.$queryRaw`
        SELECT
          id,
          "commodityId",
          "hubLocality",
          "centerLatitude",
          "centerLongitude",
          "radiusMeters",
          "currentWeight",
          "moqWeight",
          "maxCapacity",
          "currentUnitPrice",
          status,
          "cutoffAt"
        FROM "OrderPool"
        WHERE id = ${poolId}
        FOR UPDATE;
      `;

      const lockedPool = lockedRows && lockedRows[0];
      if (!lockedPool) {
        throw new AppError('Order pool not found', 404);
      }

      const now = new Date();
      const cutoffDate = new Date(lockedPool.cutoffAt);
      const isOpen = lockedPool.status === 'OPEN' || lockedPool.status === 'EXTENDED';

      if (!isOpen || cutoffDate <= now) {
        throw new AppError('This order pool is closed or past its cutoff window', 409, {
          code: 'POOL_CLOSED',
          poolId: lockedPool.id,
          commodityId: lockedPool.commodityId,
          status: lockedPool.status,
        });
      }

      // 3. Load kitchen and commodity discount tiers inside the transaction
      const [kitchen, commodity] = await Promise.all([
        tx.kitchen.findUnique({
          where: { id: kitchenId },
          select: {
            id: true,
            name: true,
            locality: true,
            latitude: true,
            longitude: true,
          },
        }),
        tx.commodity.findUnique({
          where: { id: lockedPool.commodityId },
          include: {
            tiers: { orderBy: { minWeight: 'asc' } },
          },
        }),
      ]);

      if (!kitchen) {
        throw new AppError('Kitchen profile not found', 404);
      }
      if (!commodity) {
        throw new AppError('Associated commodity not found', 404);
      }

      const distanceMeters = haversineMeters(
        kitchen.latitude,
        kitchen.longitude,
        Number(lockedPool.centerLatitude),
        Number(lockedPool.centerLongitude)
      );

      if (!isWithinBoundary(distanceMeters, Number(lockedPool.radiusMeters))) {
        throw new AppError(
          `Your kitchen is ${(distanceMeters / 1000).toFixed(2)} km away, outside this pool's ${
            Number(lockedPool.radiusMeters) / 1000
          } km delivery radius`,
          400,
          {
            code: 'OUT_OF_RADIUS',
            distanceMeters,
            radiusMeters: Number(lockedPool.radiusMeters),
            commodityId: lockedPool.commodityId,
          }
        );
      }

      // 4. Enforce strict capacity cap under the row lock
      const previousWeight = Number(lockedPool.currentWeight);
      const maxCapacity = Number(lockedPool.maxCapacity);
      const remainingCapacity = Number(Math.max(0, maxCapacity - previousWeight).toFixed(2));

      if (previousWeight + weight > maxCapacity) {
        throw new AppError(
          `Pool capacity exceeded. Only ${remainingCapacity} ${commodity.unit} remaining.`,
          409,
          {
            code: 'POOL_CAPACITY_EXCEEDED',
            poolId: lockedPool.id,
            commodityId: lockedPool.commodityId,
            requestedWeight: weight,
            remainingCapacity,
            maxCapacity,
          }
        );
      }

      const nextWeight = Number((previousWeight + weight).toFixed(2));

      // 5. Recalculate wholesale discount tier across the new aggregated pool weight
      const transition = evaluateTierTransition(
        commodity.retailPrice,
        commodity.tiers,
        previousWeight,
        nextWeight
      );

      const projection = calculateSubOrderProjection(
        commodity.retailPrice,
        transition.newUnitPrice,
        weight
      );

      // 6. Insert sub-order and atomically update pool weight + unlocked unit price
      const subOrder = await tx.subOrder.create({
        data: {
          poolId: lockedPool.id,
          kitchenId: kitchen.id,
          idempotencyKey: normalizedKey,
          quantityWeight: weight,
          totalAmount: projection.totalAmount,
          savingsAmount: projection.savingsAmount,
          status: 'PLEDGED',
        },
      });

      const updatedPool = await tx.orderPool.update({
        where: { id: lockedPool.id },
        data: {
          currentWeight: nextWeight,
          currentUnitPrice: transition.newUnitPrice,
        },
        include: {
          commodity: {
            include: {
              tiers: { orderBy: { minWeight: 'asc' } },
              wholesaler: {
                select: { id: true, businessName: true, rating: true },
              },
            },
          },
        },
      });

      const participantsCount = await tx.subOrder.count({
        where: {
          poolId: lockedPool.id,
          status: { not: 'CANCELLED' },
        },
      });

      return {
        replayed: false,
        subOrder,
        pool: {
          ...updatedPool,
          distanceMeters,
          hubRoomKey: getHubRoomKey(updatedPool.centerLatitude, updatedPool.centerLongitude),
          participantsCount,
          moqReached: nextWeight >= Number(updatedPool.moqWeight),
          fillPercent: Math.min(
            100,
            Math.round((nextWeight / Math.max(Number(updatedPool.moqWeight), 1)) * 100)
          ),
          pricing: transition.after,
        },
        tierTransition: {
          tierUpgraded: transition.tierUpgraded,
          previousTierName: transition.previousTierName,
          newTierName: transition.newTierName,
          previousUnitPrice: transition.previousUnitPrice,
          newUnitPrice: transition.newUnitPrice,
          priceDropPerUnit: transition.priceDropPerUnit,
        },
      };
    },
    {
      isolationLevel: 'ReadCommitted',
      maxWait: 5000,
      timeout: 10000,
    }
  );
}

module.exports = { joinOrderPool };
