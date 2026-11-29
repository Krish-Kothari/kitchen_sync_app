const prisma = require('../config/prisma');
const config = require('../config/env');
const { haversineMeters, getHubRoomKey } = require('../utils/geo');
const { resolveTierPrice } = require('../utils/tierPricing');

const MIN_RADIUS_METERS = 500;
const MAX_RADIUS_METERS = 10000;
// Half-meter tolerance prevents WGS-84 spheroid vs Haversine rounding from dropping exact 3000m edge kitchens
const BOUNDARY_EPSILON_METERS = 0.5;

function normalizeRadiusMeters(radiusMeters, fallback = config.defaultRadiusMeters) {
  const parsed = Number(radiusMeters);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(MAX_RADIUS_METERS, Math.max(MIN_RADIUS_METERS, Math.round(parsed)));
}

function isWithinBoundary(distanceMeters, limitMeters) {
  return Number(distanceMeters) <= Number(limitMeters) + BOUNDARY_EPSILON_METERS;
}

async function enrichPoolsWithDistance(matchedRows) {
  if (!matchedRows.length) return [];

  const distanceById = new Map(
    matchedRows.map((row) => [row.id, Math.max(0, Math.round(Number(row.distanceMeters || 0)))])
  );

  const pools = await prisma.orderPool.findMany({
    where: { id: { in: matchedRows.map((r) => r.id) } },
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
        select: {
          id: true,
          name: true,
          locality: true,
        },
      },
      _count: {
        select: { subOrders: true },
      },
    },
  });

  return pools
    .map((pool) => {
      const pricing = resolveTierPrice(
        pool.commodity.retailPrice,
        pool.commodity.tiers,
        pool.currentWeight
      );

      const fillPercent = Math.min(
        100,
        Math.round((pool.currentWeight / Math.max(pool.moqWeight, 1)) * 100)
      );

      return {
        ...pool,
        distanceMeters: distanceById.get(pool.id) ?? 0,
        hubRoomKey: getHubRoomKey(pool.centerLatitude, pool.centerLongitude),
        participantsCount: pool._count.subOrders,
        moqReached: pool.currentWeight >= pool.moqWeight,
        fillPercent,
        pricing,
      };
    })
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

async function findNearbyOpenPools({
  latitude,
  longitude,
  radiusMeters = config.defaultRadiusMeters,
  commodityId = null,
}) {
  const effectiveRadius = normalizeRadiusMeters(radiusMeters);
  const toleranceRadius = effectiveRadius + BOUNDARY_EPSILON_METERS;
  let matchedRows = [];

  try {
    if (commodityId) {
      matchedRows = await prisma.$queryRaw`
        SELECT
          id,
          ROUND(
            extensions.ST_Distance(
              center_location,
              extensions.ST_SetSRID(
                extensions.ST_MakePoint(${longitude}, ${latitude}),
                4326
              )::extensions.geography
            )::numeric,
            2
          )::double precision AS "distanceMeters"
        FROM "OrderPool"
        WHERE status IN ('OPEN', 'EXTENDED')
          AND "cutoffAt" > NOW()
          AND "commodityId" = ${commodityId}
          AND center_location IS NOT NULL
          AND extensions.ST_DWithin(
            center_location,
            extensions.ST_SetSRID(
              extensions.ST_MakePoint(${longitude}, ${latitude}),
              4326
            )::extensions.geography,
            GREATEST("radiusMeters", ${effectiveRadius}) + ${BOUNDARY_EPSILON_METERS}
          )
        ORDER BY "distanceMeters" ASC;
      `;
    } else {
      matchedRows = await prisma.$queryRaw`
        SELECT
          id,
          ROUND(
            extensions.ST_Distance(
              center_location,
              extensions.ST_SetSRID(
                extensions.ST_MakePoint(${longitude}, ${latitude}),
                4326
              )::extensions.geography
            )::numeric,
            2
          )::double precision AS "distanceMeters"
        FROM "OrderPool"
        WHERE status IN ('OPEN', 'EXTENDED')
          AND "cutoffAt" > NOW()
          AND center_location IS NOT NULL
          AND extensions.ST_DWithin(
            center_location,
            extensions.ST_SetSRID(
              extensions.ST_MakePoint(${longitude}, ${latitude}),
              4326
            )::extensions.geography,
            GREATEST("radiusMeters", ${effectiveRadius}) + ${BOUNDARY_EPSILON_METERS}
          )
        ORDER BY "distanceMeters" ASC;
      `;
    }
  } catch (_postgisFallback) {
    const whereClause = {
      status: { in: ['OPEN', 'EXTENDED'] },
      cutoffAt: { gt: new Date() },
      ...(commodityId ? { commodityId } : {}),
    };

    const candidates = await prisma.orderPool.findMany({
      where: whereClause,
      select: {
        id: true,
        centerLatitude: true,
        centerLongitude: true,
        radiusMeters: true,
      },
    });

    matchedRows = candidates
      .map((pool) => ({
        id: pool.id,
        limitMeters: Math.max(pool.radiusMeters || effectiveRadius, effectiveRadius),
        distanceMeters: haversineMeters(
          latitude,
          longitude,
          pool.centerLatitude,
          pool.centerLongitude
        ),
      }))
      .filter((row) => isWithinBoundary(row.distanceMeters, Math.min(row.limitMeters, toleranceRadius)));
  }

  return enrichPoolsWithDistance(matchedRows);
}

module.exports = {
  BOUNDARY_EPSILON_METERS,
  normalizeRadiusMeters,
  isWithinBoundary,
  findNearbyOpenPools,
  enrichPoolsWithDistance,
};
