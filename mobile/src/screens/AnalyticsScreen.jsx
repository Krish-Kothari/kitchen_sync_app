import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { analyticsApi } from '../services/api';
import { ErrorBanner, SectionCard, StatusBadge } from '../components/UIKit';
import { COLORS, RADIUS } from '../theme/colors';

export default function AnalyticsScreen() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async ({ isRefresh = false } = {}) => {
    setError('');
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const res = await analyticsApi.getMySavings(6);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAnalytics();
    }, [loadAnalytics])
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Computing procurement savings...</Text>
      </SafeAreaView>
    );
  }

  const overview = data?.overview || {
    totalWholesaleSpend: 0,
    totalRetailBaseline: 0,
    totalSavings: 0,
    avgDiscountPercent: 0,
    totalWeightPooled: 0,
    deliveredOrdersCount: 0,
    activeOrdersCount: 0,
  };
  const monthlySeries = data?.monthlySeries || [];
  const topIngredients = data?.topIngredients || [];
  const maxMonthSavings = Math.max(1, ...monthlySeries.map((m) => Number(m.savings || 0)));

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadAnalytics({ isRefresh: true })}
            tintColor={COLORS.primary}
          />
        }
      >
        <ErrorBanner message={error} />

        <SectionCard style={styles.heroCard}>
          <StatusBadge
            label={`AVG ${overview.avgDiscountPercent}% BELOW RETAIL`}
            variant="success"
          />
          <Text style={styles.heroLabel}>Cumulative Wholesale Savings</Text>
          <Text style={styles.heroAmount}>₹{overview.totalSavings.toLocaleString('en-IN')}</Text>
          <Text style={styles.heroSub}>
            Paid ₹{overview.totalWholesaleSpend.toLocaleString('en-IN')} via CloudPool vs ₹
            {overview.totalRetailBaseline.toLocaleString('en-IN')} local retail baseline
          </Text>
        </SectionCard>

        <View style={styles.kpiRow}>
          <SectionCard style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Volume Pooled</Text>
            <Text style={styles.kpiVal}>{overview.totalWeightPooled} units</Text>
          </SectionCard>
          <SectionCard style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Delivered Pools</Text>
            <Text style={styles.kpiVal}>{overview.deliveredOrdersCount}</Text>
          </SectionCard>
          <SectionCard style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Live Pools</Text>
            <Text style={styles.kpiVal}>{overview.activeOrdersCount}</Text>
          </SectionCard>
        </View>

        <SectionCard style={styles.card}>
          <Text style={styles.sectionTitle}>Monthly Savings Trend (Last 6 Months)</Text>
          <View style={styles.chartRow}>
            {monthlySeries.map((m) => {
              const barPct = Math.max(
                6,
                Math.round((Number(m.savings || 0) / maxMonthSavings) * 100)
              );
              return (
                <View key={m.monthKey} style={styles.barCol}>
                  <Text style={styles.barValue}>
                    {m.savings > 0 ? `₹${Math.round(m.savings)}` : '₹0'}
                  </Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          height: `${barPct}%`,
                          backgroundColor: m.savings > 0 ? COLORS.primary : '#CBD5E1',
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.barLabel}>{m.label.split(' ')[0]}</Text>
                </View>
              );
            })}
          </View>
        </SectionCard>

        <SectionCard style={styles.card}>
          <Text style={styles.sectionTitle}>Top Pooled Ingredients</Text>
          {topIngredients.length === 0 ? (
            <Text style={styles.emptyText}>
              Join your first 3 km order pool to start tracking ingredient-level mandi savings.
            </Text>
          ) : (
            topIngredients.map((item, idx) => (
              <View
                key={item.commodityId}
                style={[styles.ingRow, idx === topIngredients.length - 1 && styles.ingRowLast]}
              >
                <View style={styles.ingLeft}>
                  <Text style={styles.ingName}>{item.name}</Text>
                  <Text style={styles.ingMeta}>
                    {item.totalWeight} {item.unit} across {item.ordersCount} order(s) • Spend ₹
                    {Math.round(item.wholesaleSpend)}
                  </Text>
                </View>
                <View style={styles.ingRight}>
                  <Text style={styles.ingSavings}>+₹{Math.round(item.savings)}</Text>
                  <Text style={styles.ingSavedTag}>saved</Text>
                </View>
              </View>
            ))
          )}
        </SectionCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg },
  loadingText: { marginTop: 10, color: COLORS.textSecondary, fontWeight: '600' },
  scroll: { padding: 16, paddingBottom: 36 },
  heroCard: {
    backgroundColor: '#0F172A',
    borderColor: '#1E293B',
    marginBottom: 14,
  },
  heroLabel: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 10,
  },
  heroAmount: {
    color: '#4ADE80',
    fontSize: 34,
    fontWeight: '900',
    marginTop: 4,
  },
  heroSub: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 6,
    lineHeight: 18,
  },
  kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  kpiCard: { flex: 1, alignItems: 'center', padding: 12 },
  kpiLabel: { fontSize: 11, color: COLORS.textSecondary, marginBottom: 4 },
  kpiVal: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  card: { marginBottom: 14 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 14,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 165,
    paddingTop: 10,
  },
  barCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  barValue: { fontSize: 10, fontWeight: '700', color: COLORS.primaryDark, marginBottom: 4 },
  barTrack: {
    width: 24,
    height: 112,
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.sm,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barFill: { width: '100%', borderRadius: RADIUS.sm },
  barLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary, marginTop: 6 },
  ingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  ingRowLast: { borderBottomWidth: 0, paddingBottom: 2 },
  ingLeft: { flex: 1, marginRight: 10 },
  ingName: { fontSize: 14, fontWeight: '800', color: COLORS.textPrimary },
  ingMeta: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  ingRight: { alignItems: 'flex-end' },
  ingSavings: { fontSize: 15, fontWeight: '800', color: COLORS.primaryDark },
  ingSavedTag: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted },
  emptyText: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19 },
});
