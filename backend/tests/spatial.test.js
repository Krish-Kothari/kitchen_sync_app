const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeRadiusMeters,
  isWithinBoundary,
} = require('../src/services/spatial.service');
const { resolveTierPrice } = require('../src/utils/tierPricing');

describe('Spatial Boundary & Radius Normalization Tests', () => {
  it('clamps radius inputs to safe bounds [500m, 10000m] with fallback', () => {
    assert.equal(normalizeRadiusMeters(undefined, 3000), 3000);
    assert.equal(normalizeRadiusMeters(-200, 3000), 3000);
    assert.equal(normalizeRadiusMeters(150), 500);
    assert.equal(normalizeRadiusMeters(25000), 10000);
    assert.equal(normalizeRadiusMeters(3000.4), 3000);
  });

  it('includes kitchens sitting right on the 3000m floating-point boundary edge', () => {
    assert.equal(isWithinBoundary(2999.9, 3000), true);
    assert.equal(isWithinBoundary(3000.0, 3000), true);
    assert.equal(isWithinBoundary(3000.49, 3000), true);
    assert.equal(isWithinBoundary(3000.51, 3000), false);
    assert.equal(isWithinBoundary(3150, 3000), false);
  });
});

describe('Wholesale Discount Tier Resolver Tests', () => {
  const onionTiers = [
    { tierName: 'Tier 3 (Mandi)', minWeight: 200, unitPrice: 25 },
    { tierName: 'Tier 1 (MOQ)', minWeight: 50, unitPrice: 34 },
    { tierName: 'Tier 2 (Bulk)', minWeight: 100, unitPrice: 29 },
  ];

  it('falls back to retail base price when below MOQ and reports weight needed', () => {
    const result = resolveTierPrice(42, onionTiers, 35);
    assert.equal(result.unitPrice, 42);
    assert.equal(result.activeTierName, 'Retail Base');
    assert.equal(result.nextTier.tierName, 'Tier 1 (MOQ)');
    assert.equal(result.nextTier.weightNeeded, 15);
  });

  it('unlocks exact tier boundaries and computes savings percentage accurately', () => {
    const tier1 = resolveTierPrice(42, onionTiers, 50);
    assert.equal(tier1.unitPrice, 34);
    assert.equal(tier1.savingsPerUnit, 8);
    assert.equal(tier1.nextTier.weightNeeded, 50);

    const tier3 = resolveTierPrice(42, onionTiers, 210);
    assert.equal(tier3.unitPrice, 25);
    assert.equal(tier3.discountPercent, 40);
    assert.equal(tier3.nextTier, null);
  });
});
