const config = require('../config/env');
const { haversineMeters } = require('../utils/geo');

const NEAR_MOQ_RATIO_THRESHOLD = 0.75;
const GRACE_WINDOW_MINUTES = 30;

/**
 * Determines whether an under-MOQ pool qualifies for a single 3 km -> 5 km
 * geographic radius expansion and 30-minute grace window extension.
 */
function shouldExpandPool(
  pool,
  effectiveWeight,
  {
    expandedRadiusMeters = config.expandedRadiusMeters,
    minFillRatio = NEAR_MOQ_RATIO_THRESHOLD,
  } = {}
) {
  const moq = Number(pool.moqWeight || 0);
  if (moq <= 0) return false;

  const currentRadius = Number(pool.radiusMeters || config.defaultRadiusMeters);
  const fillRatio = Number(effectiveWeight) / moq;

  return (
    !pool.extendedOnce &&
    currentRadius < expandedRadiusMeters &&
    fillRatio >= minFillRatio &&
    fillRatio < 1
  );
}

/**
 * Discovers verified kitchens sitting in the outer 3 km - 5 km ring so they can be
 * alerted to help push a near-MOQ pool across the finish line.
 */
async function findNewlyReachableKitchens(tx, pool, { previousRadius, nextRadius }) {
  const existingKitchenIds = new Set((pool.subOrders || []).map((s) => s.kitchenId));

  try {
    const rows = await tx.$queryRaw`
      SELECT
        id,
        name,
        locality,
        "expoPushToken",
        ROUND(
          extensions.ST_Distance(
            location,
            extensions.ST_SetSRID(
              extensions.ST_MakePoint(${pool.centerLongitude}, ${pool.centerLatitude}),
              4326
            )::extensions.geography
          )::numeric,
          0
        ) AS "distanceMeters"
      FROM "Kitchen"
      WHERE "isVerified" = true
        AND location IS NOT NULL
        AND extensions.ST_DWithin(
          location,
          extensions.ST_SetSRID(
            extensions.ST_MakePoint(${pool.centerLongitude}, ${pool.centerLatitude}),
            4326
          )::extensions.geography,
          ${nextRadius}
        )
        AND NOT extensions.ST_DWithin(
          location,
          extensions.ST_SetSRID(
            extensions.ST_MakePoint(${pool.centerLongitude}, ${pool.centerLatitude}),
            4326
          )::extensions.geography,
          ${previousRadius}
        )
      ORDER BY "distanceMeters" ASC;
    `;
    return rows.filter((k) => !existingKitchenIds.has(k.id));
  } catch (_fallback) {
    if (!tx.kitchen || typeof tx.kitchen.findMany !== 'function') {
      return [];
    }

    const candidates = await tx.kitchen.findMany({
      where: { isVerified: true },
      select: {
        id: true,
        name: true,
        locality: true,
        latitude: true,
        longitude: true,
        expoPushToken: true,
      },
    });

    return candidates
      .filter((k) => !existingKitchenIds.has(k.id))
      .map((k) => ({
        ...k,
        distanceMeters: haversineMeters(
          pool.centerLatitude,
          pool.centerLongitude,
          k.latitude,
          k.longitude
        ),
      }))
      .filter((k) => k.distanceMeters > previousRadius && k.distanceMeters <= nextRadius)
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  }
}

async function expandPoolRadius(
  tx,
  pool,
  {
    expandedRadiusMeters = config.expandedRadiusMeters,
    graceMinutes = GRACE_WINDOW_MINUTES,
    now = new Date(),
  } = {}
) {
  const previousRadius = Number(pool.radiusMeters || config.defaultRadiusMeters);
  const newCutoffAt = new Date(now.getTime() + graceMinutes * 60 * 1000);

  const updatedPool = await tx.orderPool.update({
    where: { id: pool.id },
    data: {
      radiusMeters: expandedRadiusMeters,
      status: 'EXTENDED',
      extendedOnce: true,
      cutoffAt: newCutoffAt,
    },
  });

  const newlyReachableKitchens = await findNewlyReachableKitchens(tx, pool, {
    previousRadius,
    nextRadius: expandedRadiusMeters,
  });

  return {
    updatedPool,
    previousRadius,
    newRadius: expandedRadiusMeters,
    newCutoffAt,
    graceMinutes,
    newlyReachableKitchens,
  };
}

module.exports = {
  NEAR_MOQ_RATIO_THRESHOLD,
  GRACE_WINDOW_MINUTES,
  shouldExpandPool,
  findNewlyReachableKitchens,
  expandPoolRadius,
};
