function buildPoNumber(pool, now = new Date()) {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const hubCode = String(pool.hubLocality || 'HUB')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(3, 'X');
  const suffix = String(pool.id || '0000')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(-5);

  return `PO-${yyyy}${mm}${dd}-${hubCode}-${suffix}`;
}

/**
 * Generates a single idempotent ConsolidatedPO for the wholesaler whenever a
 * geographic micro-order pool meets MOQ and locks into CONFIRMED status.
 */
async function generateConsolidatedPO(
  tx,
  { pool, totalWeight, finalUnitPrice, routeWaypoints = null, now = new Date() }
) {
  const existing = await tx.consolidatedPO.findUnique({
    where: { poolId: pool.id },
  });

  if (existing) {
    return existing;
  }

  const normalizedWeight = Number(Number(totalWeight).toFixed(2));
  const normalizedPrice = Number(Number(finalUnitPrice).toFixed(2));
  const totalCost = Number((normalizedWeight * normalizedPrice).toFixed(2));
  const poNumber = buildPoNumber(pool, now);

  return tx.consolidatedPO.create({
    data: {
      poolId: pool.id,
      wholesalerId: pool.commodity.wholesalerId,
      poNumber,
      totalWeight: normalizedWeight,
      finalUnitPrice: normalizedPrice,
      totalCost,
      routeWaypoints,
    },
  });
}

module.exports = {
  buildPoNumber,
  generateConsolidatedPO,
};
