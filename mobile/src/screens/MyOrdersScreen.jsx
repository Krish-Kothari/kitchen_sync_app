import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { poolApi } from '../services/api';
import useHubSocket from '../hooks/useHubSocket';
import CountdownTimer from '../components/CountdownTimer';
import PoolProgressBar from '../components/PoolProgressBar';
import {
  ErrorBanner,
  PrimaryButton,
  SecondaryButton,
  SectionCard,
  StatusBadge,
} from '../components/UIKit';
import { COLORS, RADIUS } from '../theme/colors';

const STATUS_FILTERS = [
  { key: 'ALL', label: 'All' },
  { key: 'PLEDGED', label: 'Pooling' },
  { key: 'LOCKED', label: 'Confirmed' },
  { key: 'DELIVERED', label: 'Delivered' },
];

function getStatusBadgeMeta(status) {
  switch (status) {
    case 'LOCKED':
      return { label: 'Rate Locked', variant: 'success' };
    case 'OUT_FOR_DELIVERY':
      return { label: 'On Milk-Run', variant: 'warning' };
    case 'DELIVERED':
      return { label: 'Delivered', variant: 'success' };
    case 'CANCELLED':
      return { label: 'Cancelled', variant: 'danger' };
    default:
      return { label: 'Pooling Live', variant: 'info' };
  }
}

export default function MyOrdersScreen({ navigation }) {
  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState({ activeOrdersCount: 0, totalEstimatedSavings: 0 });
  const [selectedFilter, setSelectedFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchOrders = useCallback(
    async ({ isRefresh = false } = {}) => {
      setError('');
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      try {
        const data = await poolApi.getMyOrders(selectedFilter);
        setOrders(data.subOrders || []);
        if (data.summary) {
          setSummary(data.summary);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedFilter]
  );

  useFocusEffect(
    useCallback(() => {
      fetchOrders();
    }, [fetchOrders])
  );

  useHubSocket({
    onPoolUpdated: ({ pool }) => {
      if (!pool) return;
      setOrders((prev) => {
        let changed = false;
        const next = prev.map((order) => {
          if (order.poolId !== pool.id || order.isPriceLocked) return order;
          changed = true;
          const nextUnitPrice = pool.pricing?.unitPrice ?? pool.currentUnitPrice;
          const projectedTotal = Number((order.quantityWeight * nextUnitPrice).toFixed(2));
          const projectedSavings = Number(
            Math.max(0, order.retailTotal - projectedTotal).toFixed(2)
          );

          return {
            ...order,
            liveUnitPrice: nextUnitPrice,
            projectedTotal,
            projectedSavings,
            poolSummary: {
              ...order.poolSummary,
              currentWeight: pool.currentWeight,
              participantsCount: pool.participantsCount ?? order.poolSummary.participantsCount,
              fillPercent: pool.fillPercent ?? order.poolSummary.fillPercent,
              activeTierName: pool.pricing?.activeTierName ?? order.poolSummary.activeTierName,
              nextTier: pool.pricing?.nextTier ?? order.poolSummary.nextTier,
            },
          };
        });

        if (changed) {
          const totalEstimatedSavings = next
            .filter((o) => o.status !== 'CANCELLED')
            .reduce((acc, o) => acc + Number(o.projectedSavings || 0), 0);
          setSummary((s) => ({
            ...s,
            totalEstimatedSavings: Number(totalEstimatedSavings.toFixed(2)),
          }));
        }
        return changed ? next : prev;
      });
    },
  });

  function renderOrderCard({ item }) {
    const ps = item.poolSummary;
    const badge = getStatusBadgeMeta(item.status);
    const isPoolOpen = ps.status === 'OPEN' || ps.status === 'EXTENDED';
    const canVerifyDelivery =
      item.status === 'LOCKED' || item.status === 'OUT_FOR_DELIVERY';

    return (
      <SectionCard style={styles.card}>
        <View style={styles.cardTop}>
          <View style={styles.titleWrap}>
            <Text style={styles.hubLabel}>
              {ps.hubLocality} Hub • {ps.participantsCount} kitchens pooled
            </Text>
            <Text style={styles.commodityName}>{ps.commodityName}</Text>
            <Text style={styles.supplierName}>{ps.wholesalerName}</Text>
          </View>
          <StatusBadge label={badge.label} variant={badge.variant} />
        </View>

        {isPoolOpen ? (
          <View style={styles.timerWrap}>
            <CountdownTimer cutoffAt={ps.cutoffAt} compact />
          </View>
        ) : null}

        <View style={styles.metricsRow}>
          <View style={styles.metricCol}>
            <Text style={styles.metricLabel}>Your Order</Text>
            <Text style={styles.metricVal}>
              {item.quantityWeight} {ps.unit}
            </Text>
          </View>
          <View style={styles.metricCol}>
            <Text style={styles.metricLabel}>
              {item.isPriceLocked ? 'Locked Rate' : 'Live Rate'}
            </Text>
            <Text style={styles.metricRate}>
              ₹{item.liveUnitPrice}/{ps.unit}
            </Text>
          </View>
          <View style={styles.metricCol}>
            <Text style={styles.metricLabel}>Est. Total</Text>
            <Text style={styles.metricVal}>₹{item.projectedTotal.toFixed(0)}</Text>
          </View>
          <View style={styles.metricCol}>
            <Text style={styles.metricLabel}>Saved</Text>
            <Text style={styles.savingsVal}>₹{item.projectedSavings.toFixed(0)}</Text>
          </View>
        </View>

        <PoolProgressBar
          fillPercent={ps.fillPercent}
          activeTierName={ps.activeTierName}
          currentWeight={ps.currentWeight}
          moqWeight={ps.moqWeight}
          unit={ps.unit}
          unitPrice={item.liveUnitPrice}
        />

        {ps.nextTier && isPoolOpen ? (
          <Text style={styles.retroNote}>
            Price protection active: {ps.nextTier.weightNeeded} {ps.unit} more drops your rate to ₹
            {ps.nextTier.unitPrice}/{ps.unit}
          </Text>
        ) : null}

        {canVerifyDelivery ? (
          <SecondaryButton
            title="Scan Crate QR to Verify Delivery"
            onPress={() => navigation.navigate('DeliveryScan', { order: item })}
            style={styles.scanBtn}
          />
        ) : null}

        <View style={styles.footerMeta}>
          <Text style={styles.qrMeta} numberOfLines={1}>
            Delivery Token: {item.deliveryQrCode.slice(0, 12).toUpperCase()}
          </Text>
          <Text style={styles.retailCompare}>
            vs ₹{item.retailTotal.toFixed(0)} retail
          </Text>
        </View>
      </SectionCard>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.summaryStrip}>
        <View style={styles.summaryTile}>
          <Text style={styles.summaryLabel}>Active Pools</Text>
          <Text style={styles.summaryValue}>{summary.activeOrdersCount}</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryTile}>
          <Text style={styles.summaryLabel}>Total Mandi Savings</Text>
          <Text style={styles.summarySavings}>₹{summary.totalEstimatedSavings.toFixed(0)}</Text>
        </View>
      </View>

      <View style={styles.quickBar}>
        <SecondaryButton
          title="Open QR Delivery Scanner"
          onPress={() => navigation.navigate('DeliveryScan')}
          style={styles.quickScanBtn}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterBar}
        contentContainerStyle={styles.filterContent}
      >
        {STATUS_FILTERS.map((f) => {
          const active = selectedFilter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              onPress={() => setSelectedFilter(f.key)}
              style={[styles.filterChip, active && styles.filterChipActive]}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View style={styles.bannerWrap}>
        <ErrorBanner message={error} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Loading your pooled orders...</Text>
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          renderItem={renderOrderCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchOrders({ isRefresh: true })}
              tintColor={COLORS.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>No pooled orders yet</Text>
              <Text style={styles.emptySub}>
                Join an open 3 km pool on the map or start one from the wholesale catalog to unlock mandi rates.
              </Text>
              <PrimaryButton
                title="Explore 3 km Pool Map"
                onPress={() => navigation.navigate('PoolMap')}
                style={styles.emptyBtn}
              />
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  summaryStrip: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 14,
  },
  summaryTile: { flex: 1, alignItems: 'center' },
  summaryDivider: { width: 1, backgroundColor: COLORS.border },
  summaryLabel: { fontSize: 12, color: COLORS.textSecondary, marginBottom: 4 },
  summaryValue: { fontSize: 22, fontWeight: '800', color: COLORS.textPrimary },
  summarySavings: { fontSize: 22, fontWeight: '800', color: COLORS.primaryDark },
  quickBar: { paddingHorizontal: 16, marginTop: 10 },
  quickScanBtn: { paddingVertical: 10 },
  filterBar: { maxHeight: 52, marginTop: 6 },
  filterContent: { paddingHorizontal: 16, alignItems: 'center', gap: 8 },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 8,
  },
  filterChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary },
  filterTextActive: { color: '#FFFFFF' },
  bannerWrap: { paddingHorizontal: 16, marginTop: 6 },
  listContent: { padding: 16, paddingBottom: 32 },
  card: { marginBottom: 14 },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  titleWrap: { flex: 1, marginRight: 10 },
  hubLabel: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  commodityName: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary, marginTop: 2 },
  supplierName: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  timerWrap: { marginBottom: 10 },
  metricsRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    padding: 10,
    marginBottom: 12,
  },
  metricCol: { flex: 1, alignItems: 'center' },
  metricLabel: { fontSize: 10, color: COLORS.textSecondary, marginBottom: 2 },
  metricVal: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  metricRate: { fontSize: 13, fontWeight: '800', color: COLORS.accent },
  savingsVal: { fontSize: 13, fontWeight: '800', color: COLORS.primaryDark },
  retroNote: {
    fontSize: 11,
    color: COLORS.primaryDark,
    fontWeight: '600',
    marginBottom: 10,
  },
  scanBtn: { marginBottom: 10 },
  footerMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
  },
  qrMeta: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  retailCompare: { fontSize: 11, color: COLORS.textMuted, textDecorationLine: 'line-through' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { marginTop: 10, color: COLORS.textSecondary, fontWeight: '600' },
  emptyBox: { alignItems: 'center', padding: 28 },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 6 },
  emptySub: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 18,
  },
  emptyBtn: { width: '100%' },
});
