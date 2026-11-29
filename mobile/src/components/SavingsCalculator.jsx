import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { COLORS, RADIUS } from '../theme/colors';

const STEP_PRESETS = [5, 10, 25];

export default function SavingsCalculator({
  commodity,
  quantity,
  onChangeQuantity,
  existingPoolWeight = 0,
}) {
  const numericQty = Number(quantity) || 0;

  const stats = useMemo(() => {
    if (!commodity) return null;

    const sortedTiers = [...(commodity.tiers || [])].sort(
      (a, b) => Number(a.minWeight) - Number(b.minWeight)
    );
    const projectedWeight = Number(existingPoolWeight) + numericQty;

    let unlockedTier = null;
    let nextTier = null;
    for (const tier of sortedTiers) {
      if (projectedWeight >= Number(tier.minWeight)) {
        unlockedTier = tier;
      } else if (!nextTier) {
        nextTier = tier;
      }
    }

    const bestTier = sortedTiers[sortedTiers.length - 1] || null;
    const currentUnitPrice = unlockedTier
      ? Number(unlockedTier.unitPrice)
      : Number(commodity.retailPrice);
    const bestUnitPrice = bestTier ? Number(bestTier.unitPrice) : currentUnitPrice;

    const retailSubtotal = numericQty * Number(commodity.retailPrice);
    const immediateSavings = Math.max(0, (Number(commodity.retailPrice) - currentUnitPrice) * numericQty);
    const maxPotentialSavings = Math.max(0, (Number(commodity.retailPrice) - bestUnitPrice) * numericQty);

    const maxTierWeight = bestTier ? Number(bestTier.minWeight) : Number(commodity.baseMoqWeight);
    const fillRatio = Math.min(1, projectedWeight / Math.max(maxTierWeight, 1));

    return {
      projectedWeight,
      unlockedTierName: unlockedTier ? unlockedTier.tierName : 'Waiting for MOQ',
      currentUnitPrice,
      bestUnitPrice,
      retailSubtotal,
      immediateSavings,
      maxPotentialSavings,
      nextTier,
      fillRatio,
    };
  }, [commodity, numericQty, existingPoolWeight]);

  if (!commodity || !stats) return null;

  function adjustBy(delta) {
    const next = Math.max(1, Math.min(commodity.maxPoolCapacity, numericQty + delta));
    onChangeQuantity(String(next));
  }

  return (
    <View style={styles.container}>
      <View style={styles.stepperHeader}>
        <Text style={styles.label}>Micro-Order Quantity ({commodity.unit})</Text>
        <Text style={styles.capHint}>Max {commodity.maxPoolCapacity} {commodity.unit}</Text>
      </View>

      <View style={styles.stepperRow}>
        <Pressable accessibilityRole="button" onPress={() => adjustBy(-5)} style={styles.stepBtn}>
          <Text style={styles.stepBtnText}>-5</Text>
        </Pressable>

        <TextInput
          keyboardType="numeric"
          value={String(quantity)}
          onChangeText={onChangeQuantity}
          style={styles.qtyInput}
        />

        <Pressable accessibilityRole="button" onPress={() => adjustBy(5)} style={styles.stepBtn}>
          <Text style={styles.stepBtnText}>+5</Text>
        </Pressable>
      </View>

      <View style={styles.presetRow}>
        {STEP_PRESETS.map((preset) => (
          <Pressable
            key={preset}
            onPress={() => onChangeQuantity(String(preset))}
            style={styles.presetChip}
          >
            <Text style={styles.presetText}>
              {preset} {commodity.unit}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.round(stats.fillRatio * 100)}%` }]} />
      </View>

      <View style={styles.progressMeta}>
        <Text style={styles.tierStatus}>Projected: {stats.unlockedTierName}</Text>
        {stats.nextTier ? (
          <Text style={styles.nextTierHint}>
            {Math.max(0, stats.nextTier.minWeight - stats.projectedWeight).toFixed(0)} {commodity.unit} to ₹
            {stats.nextTier.unitPrice}/{commodity.unit}
          </Text>
        ) : (
          <Text style={styles.maxTierUnlocked}>Top Mandi Rate Unlocked</Text>
        )}
      </View>

      <View style={styles.summaryBox}>
        <View style={styles.summaryCol}>
          <Text style={styles.summaryLabel}>Current Rate</Text>
          <Text style={styles.summaryValue}>
            ₹{stats.currentUnitPrice}/{commodity.unit}
          </Text>
        </View>
        <View style={styles.summaryCol}>
          <Text style={styles.summaryLabel}>Instant Savings</Text>
          <Text style={styles.savingsText}>₹{stats.immediateSavings.toFixed(0)}</Text>
        </View>
        <View style={styles.summaryCol}>
          <Text style={styles.summaryLabel}>If Pool Hits T3</Text>
          <Text style={styles.potentialText}>₹{stats.maxPotentialSavings.toFixed(0)}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    marginBottom: 14,
  },
  stepperHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary },
  capHint: { fontSize: 12, color: COLORS.textSecondary },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: {
    width: 48,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  qtyInput: {
    flex: 1,
    height: 44,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  presetRow: { flexDirection: 'row', gap: 8, marginTop: 10, marginBottom: 12 },
  presetChip: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  presetText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  progressTrack: {
    height: 8,
    borderRadius: RADIUS.full,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.full,
  },
  progressMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 12,
  },
  tierStatus: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  nextTierHint: { fontSize: 12, fontWeight: '600', color: COLORS.accent },
  maxTierUnlocked: { fontSize: 12, fontWeight: '700', color: COLORS.primaryDark },
  summaryBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.sm,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  summaryCol: { flex: 1, alignItems: 'center' },
  summaryLabel: { fontSize: 11, color: COLORS.textSecondary, marginBottom: 2 },
  summaryValue: { fontSize: 14, fontWeight: '800', color: COLORS.textPrimary },
  savingsText: { fontSize: 14, fontWeight: '800', color: COLORS.primary },
  potentialText: { fontSize: 14, fontWeight: '800', color: COLORS.primaryDark },
});
