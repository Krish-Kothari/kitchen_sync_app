const crypto = require('crypto');
const prisma = require('../config/prisma');
const AppError = require('../utils/appError');
const { haversineMeters, getHubRoomKey } = require('../utils/geo');
const { isWithinBoundary } = require('./spatial.service');

/**
 * Atomically joins a kitchen's micro-order into an active OrderPool.
 * Acquires a PostgreSQL row-level write lock (SELECT ... FOR UPDATE) on the pool row
 * inside a Prisma interactive transaction to prevent concurrent lost updates or overselling.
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
        include: { pool: true },
      });

      if (existingSubOrder) {
        return {
          replayed: true,
          subOrder: existingSubOrder,
          pool: existingSubOrder.pool,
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

      // 3. Validate kitchen eligibility and delivery cluster radius
      const kitchen = await tx.kitchen.findUnique({
        where: { id: kitchenId },
        select: {
          id: true,
          name: true,
          locality: true,
          latitude: true,
          longitude: true,
        },
      });

      if (!kitchen) {
        throw new AppError('Kitchen profile not found', 404);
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
          `Pool capacity exceeded. Only ${remainingCapacity} units remaining.`,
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

      // 5. Atomically insert sub-order and increment pool weight
      const subOrder = await tx.subOrder.create({
        data: {
          poolId: lockedPool.id,
          kitchenId: kitchen.id,
          idempotencyKey: normalizedKey,
          quantityWeight: weight,
          status: 'PLEDGED',
        },
      });

      const updatedPool = await tx.orderPool.update({
        where: { id: lockedPool.id },
        data: {
          currentWeight: nextWeight,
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
