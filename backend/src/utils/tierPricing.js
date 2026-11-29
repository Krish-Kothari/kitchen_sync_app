function sortTiersAscending(tiers = []) {
  return [...tiers].sort((a, b) => Number(a.minWeight) - Number(b.minWeight));
}

function resolveTierPrice(retailPrice, tiers = [], totalWeight = 0) {
  const sorted = sortTiersAscending(tiers);
  let activeTier = null;
  let nextTier = null;

  for (const tier of sorted) {
    if (totalWeight >= Number(tier.minWeight)) {
      activeTier = tier;
    } else if (!nextTier) {
      nextTier = tier;
    }
  }

  const unitPrice = activeTier ? Number(activeTier.unitPrice) : Number(retailPrice);
  const savingsPerUnit = Math.max(0, Number(retailPrice) - unitPrice);
  const discountPercent =
    Number(retailPrice) > 0
      ? Math.round((savingsPerUnit / Number(retailPrice)) * 100)
      : 0;

  return {
    unitPrice,
    activeTierName: activeTier ? activeTier.tierName : 'Retail Base',
    savingsPerUnit,
    discountPercent,
    nextTier: nextTier
      ? {
          tierName: nextTier.tierName,
          minWeight: Number(nextTier.minWeight),
          unitPrice: Number(nextTier.unitPrice),
          weightNeeded: Number(Math.max(0, Number(nextTier.minWeight) - totalWeight).toFixed(2)),
        }
      : null,
  };
}

function evaluateTierTransition(retailPrice, tiers = [], previousWeight = 0, nextWeight = 0) {
  const before = resolveTierPrice(retailPrice, tiers, previousWeight);
  const after = resolveTierPrice(retailPrice, tiers, nextWeight);
  const priceDropPerUnit = Number(Math.max(0, before.unitPrice - after.unitPrice).toFixed(2));
  const tierUpgraded = after.unitPrice < before.unitPrice;

  return {
    before,
    after,
    tierUpgraded,
    priceDropPerUnit,
    previousTierName: before.activeTierName,
    newTierName: after.activeTierName,
    previousUnitPrice: before.unitPrice,
    newUnitPrice: after.unitPrice,
  };
}

function calculateSubOrderProjection(retailPrice, effectiveUnitPrice, quantityWeight) {
  const qty = Number(quantityWeight) || 0;
  const retail = Number(retailPrice) || 0;
  const unit = Number(effectiveUnitPrice) || retail;
  const totalAmount = Number((qty * unit).toFixed(2));
  const retailAmount = Number((qty * retail).toFixed(2));
  const savingsAmount = Number(Math.max(0, retailAmount - totalAmount).toFixed(2));

  return {
    effectiveUnitPrice: unit,
    totalAmount,
    retailAmount,
    savingsAmount,
  };
}

module.exports = {
  sortTiersAscending,
  resolveTierPrice,
  evaluateTierTransition,
  calculateSubOrderProjection,
};
