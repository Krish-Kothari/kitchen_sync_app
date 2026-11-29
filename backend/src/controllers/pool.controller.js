const crypto = require('crypto');
const prisma = require('../config/prisma');
const config = require('../config/env');
const AppError = require('../utils/appError');
const { isValidCoordinate, getHubRoomKey } = require('../utils/geo');
const { resolveTierPrice, calculateSubOrderProjection } = require('../utils/tierPricing');
const { findNearbyOpenPools } = require('../services/spatial.service');
const { joinOrderPool } = require('../services/poolJoin.service');
const { emitPoolCreated, emitPoolUpdated } = require('../sockets/poolSocket');

async function getNearbyPools(req, res, next) {
  try {
    const kitchen = await prisma.kitchen.findUnique({
      where: { id: req.user.id },
      select: { latitude: true, longitude: true, locality: true },
    });

    if (!kitchen) {
      throw new AppError('Kitchen profile not found', 404);
    }

    const lat = req.query.latitude !== undefined ? Number(req.query.latitude) : kitchen.latitude;
    const lng = req.query.longitude !== undefined ? Number(req.query.longitude) : kitchen.longitude;

    if (!isValidCoordinate(lat, lng)) {
      throw new AppError('Invalid latitude or longitude query parameters', 400);
    }

    const radiusMeters = Number(req.query.radiusMeters) || config.defaultRadiusMeters;
    const commodityId = req.query.commodityId ? String(req.query.commodityId) : null;

    const pools = await findNearbyOpenPools({
      latitude: lat,
      longitude: lng,
      radiusMeters,
      commodityId,
    });

    res.status(200).json({
      origin: { latitude: lat, longitude: lng, locality: kitchen.locality },
      radiusMeters,
      count: pools.length,
      pools,
    });
  } catch (err) {
    next(err);
  }
}

async function getMySubOrders(req, res, next) {
  try {
    const { status } = req.query;
    const allowedStatuses = ['PLEDGED', 'LOCKED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];

    const where = {
      kitchenId: req.user.id,
      ...(status && allowedStatuses.includes(String(status).toUpperCase())
        ? { status: String(status).toUpperCase() }
        : {}),
    };

    const subOrders = await prisma.subOrder.findMany({
      where,
      include: {
        pool: {
          include: {
            commodity: {
              include: {
                tiers: { orderBy: { minWeight: 'asc' } },
                wholesaler: {
                  select: { id: true, businessName: true, rating: true },
                },
              },
            },
            _count: { select: { subOrders: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    let totalEstimatedSavings = 0;
    let activeOrdersCount = 0;

    const enriched = subOrders.map((order) => {
      const pool = order.pool;
      const pricing = resolveTierPrice(
        pool.commodity.retailPrice,
        pool.commodity.tiers,
        pool.currentWeight
      );

      const effectiveUnitPrice =
        order.unitPriceLocked !== null && order.unitPriceLocked !== undefined
          ? Number(order.unitPriceLocked)
          : pricing.unitPrice;

      const projection = calculateSubOrderProjection(
        pool.commodity.retailPrice,
        effectiveUnitPrice,
        order.quantityWeight
      );

      if (order.status !== 'CANCELLED') {
        totalEstimatedSavings += projection.savingsAmount;
      }
      if (order.status === 'PLEDGED' || order.status === 'LOCKED' || order.status === 'OUT_FOR_DELIVERY') {
        activeOrdersCount += 1;
      }

      return {
        ...order,
        liveUnitPrice: effectiveUnitPrice,
        isPriceLocked: order.unitPriceLocked !== null,
        projectedTotal: projection.totalAmount,
        retailTotal: projection.retailAmount,
        projectedSavings: projection.savingsAmount,
        poolSummary: {
          id: pool.id,
          status: pool.status,
          hubLocality: pool.hubLocality,
          cutoffAt: pool.cutoffAt,
          currentWeight: pool.currentWeight,
          moqWeight: pool.moqWeight,
          maxCapacity: pool.maxCapacity,
          participantsCount: pool._count.subOrders,
          fillPercent: Math.min(
            100,
            Math.round((pool.currentWeight / Math.max(pool.moqWeight, 1)) * 100)
          ),
          activeTierName: pricing.activeTierName,
          nextTier: pricing.nextTier,
          commodityName: pool.commodity.name,
          unit: pool.commodity.unit,
          retailPrice: pool.commodity.retailPrice,
          wholesalerName: pool.commodity.wholesaler?.businessName,
        },
      };
    });

    res.status(200).json({
      count: enriched.length,
      summary: {
        activeOrdersCount,
        totalEstimatedSavings: Number(totalEstimatedSavings.toFixed(2)),
      },
      subOrders: enriched,
    });
  } catch (err) {
    next(err);
  }
}

async function getPoolById(req, res, next) {
  try {
    const { poolId } = req.params;

    const pool = await prisma.orderPool.findUnique({
      where: { id: poolId },
      include: {
        commodity: {
          include: {
            tiers: { orderBy: { minWeight: 'asc' } },
            wholesaler: {
              select: {
                id: true,
                businessName: true,
                mandiAddress: true,
                rating: true,
              },
            },
          },
        },
        createdBy: {
          select: { id: true, name: true, locality: true },
        },
        subOrders: {
          where: { status: { not: 'CANCELLED' } },
          include: {
            kitchen: {
              select: { id: true, name: true, locality: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!pool) {
      throw new AppError('Order pool not found', 404);
    }

    const pricing = resolveTierPrice(
      pool.commodity.retailPrice,
      pool.commodity.tiers,
      pool.currentWeight
    );

    res.status(200).json({
      pool: {
        ...pool,
        hubRoomKey: getHubRoomKey(pool.centerLatitude, pool.centerLongitude),
        participantsCount: pool.subOrders.length,
        moqReached: pool.currentWeight >= pool.moqWeight,
        fillPercent: Math.min(
          100,
          Math.round((pool.currentWeight / Math.max(pool.moqWeight, 1)) * 100)
        ),
        pricing,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function createSeedPool(req, res, next) {
  try {
    const { commodityId, quantityWeight, cutoffHours = 4, radiusMeters } = req.body;

    if (!commodityId) {
      throw new AppError('commodityId is required', 400);
    }

    const weight = Number(quantityWeight);
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new AppError('quantityWeight must be a positive number', 400);
    }

    const hours = Number(cutoffHours);
    if (!Number.isFinite(hours) || hours < 1 || hours > 24) {
      throw new AppError('cutoffHours must be between 1 and 24 hours', 400);
    }

    const [kitchen, commodity] = await Promise.all([
      prisma.kitchen.findUnique({ where: { id: req.user.id } }),
      prisma.commodity.findUnique({
        where: { id: String(commodityId) },
        include: { tiers: { orderBy: { minWeight: 'asc' } } },
      }),
    ]);

    if (!kitchen) {
      throw new AppError('Kitchen profile not found', 404);
    }

    if (!commodity || !commodity.isActive) {
      throw new AppError('Commodity not found or inactive', 404);
    }

    if (weight > commodity.maxPoolCapacity) {
      throw new AppError(
        `Initial weight (${weight} ${commodity.unit}) exceeds max pool capacity (${commodity.maxPoolCapacity} ${commodity.unit})`,
        400
      );
    }

    const effectiveRadius = Math.min(
      Math.max(Number(radiusMeters) || config.defaultRadiusMeters, 1000),
      config.expandedRadiusMeters
    );

    const cutoffAt = new Date(Date.now() + hours * 60 * 60 * 1000);
    const pricing = resolveTierPrice(commodity.retailPrice, commodity.tiers, weight);
    const idempotencyKey = req.idempotencyKey || `seed_${crypto.randomUUID()}`;
    const projection = calculateSubOrderProjection(commodity.retailPrice, pricing.unitPrice, weight);

    const result = await prisma.$transaction(async (tx) => {
      const pool = await tx.orderPool.create({
        data: {
          commodityId: commodity.id,
          createdById: kitchen.id,
          hubLocality: kitchen.locality,
          centerLatitude: kitchen.latitude,
          centerLongitude: kitchen.longitude,
          radiusMeters: effectiveRadius,
          currentWeight: weight,
          moqWeight: commodity.baseMoqWeight,
          maxCapacity: commodity.maxPoolCapacity,
          currentUnitPrice: pricing.unitPrice,
          status: 'OPEN',
          cutoffAt,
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

      const subOrder = await tx.subOrder.create({
        data: {
          poolId: pool.id,
          kitchenId: kitchen.id,
          idempotencyKey,
          quantityWeight: weight,
          totalAmount: projection.totalAmount,
          savingsAmount: projection.savingsAmount,
          status: 'PLEDGED',
        },
      });

      return { pool, subOrder };
    });

    const hubRoomKey = getHubRoomKey(kitchen.latitude, kitchen.longitude);
    const enrichedPool = {
      ...result.pool,
      hubRoomKey,
      participantsCount: 1,
      moqReached: result.pool.currentWeight >= result.pool.moqWeight,
      fillPercent: Math.min(
        100,
        Math.round((result.pool.currentWeight / Math.max(result.pool.moqWeight, 1)) * 100)
      ),
      pricing,
    };

    // Broadcast only after PostgreSQL transaction commits cleanly
    emitPoolCreated({ hubRoomKey, pool: enrichedPool });

    res.status(201).json({
      message: 'Seed order pool created and opened to nearby kitchens',
      hubRoomKey,
      pool: enrichedPool,
      subOrder: result.subOrder,
    });
  } catch (err) {
    next(err);
  }
}

async function joinPool(req, res, next) {
  try {
    const { poolId } = req.params;
    const weight = Number(req.body.quantityWeight);

    if (!Number.isFinite(weight) || weight <= 0) {
      throw new AppError('quantityWeight must be a positive number', 400);
    }

    const result = await joinOrderPool({
      poolId,
      kitchenId: req.user.id,
      quantityWeight: weight,
      idempotencyKey: req.idempotencyKey,
    });

    // Skip socket broadcast on idempotent retries to avoid duplicate client flashes
    if (!result.replayed) {
      emitPoolUpdated({
        hubRoomKey: result.pool.hubRoomKey,
        pool: result.pool,
        tierTransition: result.tierTransition,
        joinedByKitchenId: req.user.id,
      });
    }

    res.status(result.replayed ? 200 : 201).json({
      message: result.replayed
        ? 'Idempotent replay: sub-order already recorded'
        : result.tierTransition.tierUpgraded
        ? `Joined pool and unlocked ${result.tierTransition.newTierName}!`
        : 'Successfully joined wholesale order pool',
      replayed: result.replayed,
      pool: result.pool,
      subOrder: result.subOrder,
      tierTransition: result.tierTransition,
    });
  } catch (err) {
    if (
      err.statusCode === 409 &&
      err.details?.commodityId &&
      (err.details.code === 'POOL_CAPACITY_EXCEEDED' || err.details.code === 'POOL_CLOSED')
    ) {
      try {
        const kitchen = await prisma.kitchen.findUnique({
          where: { id: req.user.id },
          select: { latitude: true, longitude: true },
        });

        if (kitchen) {
          const requestedWeight = Number(req.body.quantityWeight) || 0;
          const nearbySameCommodity = await findNearbyOpenPools({
            latitude: kitchen.latitude,
            longitude: kitchen.longitude,
            radiusMeters: config.expandedRadiusMeters,
            commodityId: err.details.commodityId,
          });

          const viableFallbacks = nearbySameCommodity.filter(
            (candidate) =>
              candidate.id !== req.params.poolId &&
              Number(candidate.maxCapacity) - Number(candidate.currentWeight) >= requestedWeight
          );

          err.details = {
            ...err.details,
            nearestFallbackPool: viableFallbacks[0] || null,
            suggestedPoolsCount: viableFallbacks.length,
          };
        }
      } catch (_fallbackLookupErr) {
        // Keep original 409 error intact if fallback lookup fails
      }
    }

    next(err);
  }
}

module.exports = {
  getNearbyPools,
  getMySubOrders,
  getPoolById,
  createSeedPool,
  joinPool,
};
