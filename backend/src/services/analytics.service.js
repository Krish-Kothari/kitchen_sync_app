const { resolveTierPrice, calculateSubOrderProjection } = require('../utils/tierPricing');

function formatMonthKey(dateInput) {
  const d = new Date(dateInput);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function formatMonthLabel(monthKey) {
  const [year, month] = monthKey.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Math.max(0, Math.min(11, Number(month) - 1));
  return `${names[idx]} ${year.slice(-2)}`;
}

function buildRecentMonthKeys(monthsBack = 6, now = new Date()) {
  const keys = [];
  for (let i = monthsBack - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(formatMonthKey(d));
  }
  return keys;
}

/**
 * Pure aggregator transforming a kitchen's sub-orders into monthly procurement spend,
 * wholesale savings, average discount rate, and top pooled ingredients.
 */
function computeKitchenAnalytics(subOrders = [], { monthsBack = 6, now = new Date() } = {}) {
  const recentKeys = buildRecentMonthKeys(monthsBack, now);
  const monthlyMap = new Map(
    recentKeys.map((key) => [
      key,
      {
        monthKey: key,
        label: formatMonthLabel(key),
        wholesaleSpend: 0,
        retailBaseline: 0,
        savings: 0,
        ordersCount: 0,
        totalWeight: 0,
      },
    ])
  );

  const ingredientMap = new Map();

  let totalWholesaleSpend = 0;
  let totalRetailBaseline = 0;
  let totalSavings = 0;
  let totalWeightPooled = 0;
  let deliveredCount = 0;
  let activeCount = 0;

  for (const order of subOrders) {
    if (order.status === 'CANCELLED') continue;

    const pool = order.pool;
    const commodity = pool?.commodity;
    if (!commodity) continue;

    const pricing = resolveTierPrice(
      commodity.retailPrice,
      commodity.tiers || [],
      pool.currentWeight
    );

    const effectiveUnitPrice =
      order.unitPriceLocked !== null && order.unitPriceLocked !== undefined
        ? Number(order.unitPriceLocked)
        : pricing.unitPrice;

    const calc = calculateSubOrderProjection(
      commodity.retailPrice,
      effectiveUnitPrice,
      order.quantityWeight
    );

    const weight = Number(order.quantityWeight || 0);
    totalWholesaleSpend += calc.totalAmount;
    totalRetailBaseline += calc.retailAmount;
    totalSavings += calc.savingsAmount;
    totalWeightPooled += weight;

    if (order.status === 'DELIVERED') {
      deliveredCount += 1;
    } else if (
      order.status === 'PLEDGED' ||
      order.status === 'LOCKED' ||
      order.status === 'OUT_FOR_DELIVERY'
    ) {
      activeCount += 1;
    }

    const bucketKey = formatMonthKey(order.deliveredAt || order.createdAt || now);
    const monthBucket = monthlyMap.get(bucketKey);
    if (monthBucket) {
      monthBucket.wholesaleSpend = Number((monthBucket.wholesaleSpend + calc.totalAmount).toFixed(2));
      monthBucket.retailBaseline = Number((monthBucket.retailBaseline + calc.retailAmount).toFixed(2));
      monthBucket.savings = Number((monthBucket.savings + calc.savingsAmount).toFixed(2));
      monthBucket.ordersCount += 1;
      monthBucket.totalWeight = Number((monthBucket.totalWeight + weight).toFixed(2));
    }

    const existingIng = ingredientMap.get(commodity.id) || {
      commodityId: commodity.id,
      name: commodity.name,
      category: commodity.category,
      unit: commodity.unit,
      totalWeight: 0,
      wholesaleSpend: 0,
      savings: 0,
      ordersCount: 0,
    };

    existingIng.totalWeight = Number((existingIng.totalWeight + weight).toFixed(2));
    existingIng.wholesaleSpend = Number((existingIng.wholesaleSpend + calc.totalAmount).toFixed(2));
    existingIng.savings = Number((existingIng.savings + calc.savingsAmount).toFixed(2));
    existingIng.ordersCount += 1;
    ingredientMap.set(commodity.id, existingIng);
  }

  const avgDiscountPercent =
    totalRetailBaseline > 0
      ? Number(((totalSavings / totalRetailBaseline) * 100).toFixed(1))
      : 0;

  const topIngredients = Array.from(ingredientMap.values())
    .sort((a, b) => b.savings - a.savings)
    .slice(0, 5);

  return {
    overview: {
      totalWholesaleSpend: Number(totalWholesaleSpend.toFixed(2)),
      totalRetailBaseline: Number(totalRetailBaseline.toFixed(2)),
      totalSavings: Number(totalSavings.toFixed(2)),
      avgDiscountPercent,
      totalWeightPooled: Number(totalWeightPooled.toFixed(2)),
      deliveredOrdersCount: deliveredCount,
      activeOrdersCount: activeCount,
    },
    monthlySeries: Array.from(monthlyMap.values()),
    topIngredients,
  };
}

module.exports = {
  computeKitchenAnalytics,
};
