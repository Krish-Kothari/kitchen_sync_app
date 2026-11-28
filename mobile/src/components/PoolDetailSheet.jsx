import React, { useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import CountdownTimer from './CountdownTimer';
import SavingsCalculator from './SavingsCalculator';
import { PrimaryButton, SecondaryButton, StatusBadge } from './UIKit';
import { COLORS, RADIUS } from '../theme/colors';

export default function PoolDetailSheet({
  pool,
  visible,
  onClose,
  onJoinPool,
  onCutoffExpired,
  joining = false,
}) {
  const [quantity, setQuantity] = useState('10');
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (pool) {
      const remaining = Math.max(1, Number(pool.maxCapacity) - Number(pool.currentWeight));
      setQuantity(String(Math.min(10, remaining)));
      setExpired(new Date(pool.cutoffAt).getTime() <= Date.now());
    }
  }, [pool]);

  if (!pool) return null;

  const unit = pool.commodity?.unit || 'kg';
  const remainingCap = Math.max(0, Number(pool.maxCapacity) - Number(pool.currentWeight));
  const fillPercent = Math.min(100, Number(pool.fillPercent || 0));
  const distanceKm = (Number(pool.distanceMeters || 0) / 1000).toFixed(2);

  function handleJoinSubmit() {
    if (expired) {
      Alert.alert('Pool Closed', 'This cutoff window has ended. Refresh the map for active pools.');
      return;
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      Alert.alert('Invalid Quantity', 'Enter a positive order weight.');
      return;
    }
    if (qty > remainingCap) {
      Alert.alert(
        'Capacity Exceeded',
        `Only ${remainingCap} ${unit} remaining in this pool.`
      );
      return;
    }

    if (typeof onJoinPool === 'function') {
      onJoinPool(pool, qty);
      return;
    }

    Alert.alert(
      'Ready to Join Pool',
      `Selected ${qty} ${unit} of ${pool.commodity?.name} in ${pool.hubLocality}. Atomic join endpoint connects in Day 6.`
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <TouchableOpacity style={styles.backdropTouch} activeOpacity={1} onPress={onClose} />

        <View style={styles.sheet}>
          <View style={styles.handle} />

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.headerRow}>
              <View style={styles.headerText}>
                <Text style={styles.hubMeta}>
                  {pool.hubLocality} Hub • {distanceKm} km away • {pool.radiusMeters / 1000} km radius
                </Text>
                <Text style={styles.title}>{pool.commodity?.name}</Text>
                <Text style={styles.wholesaler}>
                  Supplier: {pool.commodity?.wholesaler?.businessName || 'Verified Mandi'}
                </Text>
              </View>

              <StatusBadge
                label={pool.moqReached ? 'MOQ Met' : pool.status}
                variant={pool.moqReached ? 'success' : 'info'}
              />
            </View>

            <View style={styles.timerRow}>
              <CountdownTimer
                cutoffAt={pool.cutoffAt}
                onExpire={() => {
                  setExpired(true);
                  if (typeof onCutoffExpired === 'function') {
                    onCutoffExpired(pool.id);
                  }
                }}
              />
            </View>

            <View style={styles.statsBar}>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>Pooled Weight</Text>
                <Text style={styles.statVal}>
                  {pool.currentWeight}/{pool.moqWeight} {unit}
                </Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>Kitchens</Text>
                <Text style={styles.statVal}>{pool.participantsCount || 1}</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>Live Rate</Text>
                <Text style={styles.statPrice}>
                  ₹{pool.pricing?.unitPrice ?? pool.currentUnitPrice}/{unit}
                </Text>
              </View>
            </View>

            <View style={styles.progressSection}>
              <View style={styles.progressLabelRow}>
                <Text style={styles.progressLabel}>
                  Active Tier: {pool.pricing?.activeTierName || 'Retail Base'}
                </Text>
                <Text style={styles.progressPct}>{fillPercent}% of MOQ</Text>
              </View>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${fillPercent}%` }]} />
              </View>
              <Text style={styles.capacityNote}>
                Remaining pool capacity: {remainingCap} {unit} (Max {pool.maxCapacity} {unit})
              </Text>
            </View>

            <SavingsCalculator
              commodity={pool.commodity}
              quantity={quantity}
              onChangeQuantity={setQuantity}
              existingPoolWeight={pool.currentWeight}
            />

            <View style={styles.actionsRow}>
              <SecondaryButton title="Close" onPress={onClose} style={styles.closeBtn} />
              <PrimaryButton
                title={expired ? 'Pool Closed' : `Join Pool (+${Number(quantity) || 0} ${unit})`}
                onPress={handleJoinSubmit}
                loading={joining}
                disabled={remainingCap <= 0 || expired}
                style={styles.joinBtn}
              />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
    justifyContent: 'flex-end',
  },
  backdropTouch: { flex: 1 },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
    maxHeight: '86%',
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 999,
    backgroundColor: '#CBD5E1',
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  headerText: { flex: 1, marginRight: 10 },
  hubMeta: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.textPrimary, marginTop: 3 },
  wholesaler: { fontSize: 12, color: COLORS.textSecondary, marginTop: 3 },
  timerRow: { marginBottom: 12 },
  statsBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    marginBottom: 14,
  },
  statBox: { flex: 1, alignItems: 'center' },
  statLabel: { fontSize: 11, color: COLORS.textSecondary, marginBottom: 3 },
  statVal: { fontSize: 14, fontWeight: '800', color: COLORS.textPrimary },
  statPrice: { fontSize: 15, fontWeight: '800', color: COLORS.primaryDark },
  progressSection: { marginBottom: 14 },
  progressLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  progressLabel: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary },
  progressPct: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  progressTrack: {
    height: 10,
    backgroundColor: '#E2E8F0',
    borderRadius: RADIUS.full,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.full,
  },
  capacityNote: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 6,
  },
  actionsRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  closeBtn: { flex: 0.42 },
  joinBtn: { flex: 1 },
});
