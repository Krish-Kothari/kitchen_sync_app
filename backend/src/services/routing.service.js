const { haversineMeters } = require('../utils/geo');

const AVG_URBAN_SPEED_KMH = 22;
const STOP_UNLOAD_MINUTES = 6;

function aggregateKitchenDrops(subOrders = []) {
  const byKitchen = new Map();

  for (const order of subOrders) {
    const kitchen = order.kitchen;
    if (!kitchen) continue;

    const existing = byKitchen.get(kitchen.id);
    if (existing) {
      existing.totalWeight = Number(
        (existing.totalWeight + Number(order.quantityWeight || 0)).toFixed(2)
      );
      existing.subOrderIds.push(order.id);
      if (order.deliveryQrCode) existing.qrCodes.push(order.deliveryQrCode);
    } else {
      byKitchen.set(kitchen.id, {
        kitchenId: kitchen.id,
        kitchenName: kitchen.name,
        locality: kitchen.locality,
        address: kitchen.address,
        latitude: Number(kitchen.latitude),
        longitude: Number(kitchen.longitude),
        totalWeight: Number(order.quantityWeight || 0),
        subOrderIds: [order.id],
        qrCodes: order.deliveryQrCode ? [order.deliveryQrCode] : [],
      });
    }
  }

  return Array.from(byKitchen.values());
}

function computePathDistance(depot, stops) {
  let total = 0;
  let prev = depot;
  for (const stop of stops) {
    total += haversineMeters(prev.latitude, prev.longitude, stop.latitude, stop.longitude);
    prev = stop;
  }
  return total;
}

/**
 * 2-opt local search pass to untangle crossing segments on the greedy nearest-neighbor route.
 */
function improveWithTwoOpt(depot, orderedStops) {
  if (orderedStops.length < 3) return orderedStops;

  let best = [...orderedStops];
  let bestDistance = computePathDistance(depot, best);
  let improved = true;

  while (improved) {
    improved = false;
    for (let i = 0; i < best.length - 1; i += 1) {
      for (let j = i + 1; j < best.length; j += 1) {
        const candidate = [
          ...best.slice(0, i),
          ...best.slice(i, j + 1).reverse(),
          ...best.slice(j + 1),
        ];
        const candidateDist = computePathDistance(depot, candidate);
        if (candidateDist + 1 < bestDistance) {
          best = candidate;
          bestDistance = candidateDist;
          improved = true;
        }
      }
    }
  }

  return best;
}

/**
 * Builds an optimized multi-stop milk-run delivery sequence starting from the wholesaler's
 * mandi depot and visiting each participating kitchen in the geographic cluster.
 */
function buildMilkRunRoute({ wholesaler, subOrders = [] }) {
  const depot = {
    businessName: wholesaler?.businessName || 'Wholesale Mandi Depot',
    address: wholesaler?.mandiAddress || '',
    latitude: Number(wholesaler?.latitude || 0),
    longitude: Number(wholesaler?.longitude || 0),
  };

  const remaining = aggregateKitchenDrops(subOrders);
  if (remaining.length === 0) {
    return {
      depot,
      stops: [],
      totalDistanceMeters: 0,
      estimatedDurationMinutes: 0,
    };
  }

  // Greedy nearest-neighbor initial sequence
  const greedyOrder = [];
  let cursor = depot;
  const unvisited = [...remaining];

  while (unvisited.length > 0) {
    let nearestIdx = 0;
    let nearestDist = Infinity;

    for (let i = 0; i < unvisited.length; i += 1) {
      const dist = haversineMeters(
        cursor.latitude,
        cursor.longitude,
        unvisited[i].latitude,
        unvisited[i].longitude
      );
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestIdx = i;
      }
    }

    const [nextStop] = unvisited.splice(nearestIdx, 1);
    greedyOrder.push(nextStop);
    cursor = nextStop;
  }

  const optimizedOrder = improveWithTwoOpt(depot, greedyOrder);

  let cumulativeMeters = 0;
  let cumulativeMinutes = 0;
  let prev = depot;

  const stops = optimizedOrder.map((stop, idx) => {
    const legDistanceMeters = haversineMeters(
      prev.latitude,
      prev.longitude,
      stop.latitude,
      stop.longitude
    );
    const legDriveMinutes = (legDistanceMeters / 1000 / AVG_URBAN_SPEED_KMH) * 60;
    cumulativeMeters += legDistanceMeters;
    cumulativeMinutes += legDriveMinutes + (idx > 0 ? STOP_UNLOAD_MINUTES : 0);
    prev = stop;

    return {
      stopNumber: idx + 1,
      ...stop,
      legDistanceMeters,
      cumulativeDistanceMeters: cumulativeMeters,
      etaMinutes: Math.max(5, Math.round(cumulativeMinutes)),
    };
  });

  const estimatedDurationMinutes = Math.max(
    10,
    Math.round(cumulativeMinutes + STOP_UNLOAD_MINUTES)
  );

  return {
    depot,
    stops,
    totalDistanceMeters: cumulativeMeters,
    estimatedDurationMinutes,
  };
}

module.exports = {
  aggregateKitchenDrops,
  buildMilkRunRoute,
};
