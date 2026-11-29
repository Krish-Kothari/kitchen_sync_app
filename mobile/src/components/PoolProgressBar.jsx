import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { COLORS, RADIUS } from '../theme/colors';

export default function PoolProgressBar({
  fillPercent = 0,
  activeTierName = 'Retail Base',
  currentWeight = 0,
  moqWeight = 50,
  unit = 'kg',
  unitPrice = 0,
}) {
  const clampedPct = Math.max(0, Math.min(100, Number(fillPercent) || 0));
  const widthAnim = useRef(new Animated.Value(clampedPct)).current;
  const flashAnim = useRef(new Animated.Value(0)).current;
  const prevPriceRef = useRef(unitPrice);
  const [priceDropDelta, setPriceDropDelta] = useState(0);

  useEffect(() => {
    Animated.timing(widthAnim, {
      toValue: clampedPct,
      duration: 520,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [clampedPct, widthAnim]);

  useEffect(() => {
    const previous = Number(prevPriceRef.current);
    const current = Number(unitPrice);

    if (previous > 0 && current > 0 && current < previous) {
      const drop = Number((previous - current).toFixed(2));
      setPriceDropDelta(drop);
      flashAnim.setValue(1);
      Animated.sequence([
        Animated.delay(1800),
        Animated.timing(flashAnim, {
          toValue: 0,
          duration: 600,
          useNativeDriver: true,
        }),
      ]).start(() => setPriceDropDelta(0));
    }

    prevPriceRef.current = current;
  }, [unitPrice, flashAnim]);

  const animatedWidth = widthAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  const barColor = clampedPct >= 100 ? COLORS.primary : COLORS.accent;

  return (
    <View style={styles.wrapper}>
      <View style={styles.headerRow}>
        <Text style={styles.tierText}>
          {activeTierName} ({currentWeight}/{moqWeight} {unit})
        </Text>
        <Text style={[styles.pctText, { color: barColor }]}>{clampedPct}% MOQ</Text>
      </View>

      <View style={styles.track}>
        <Animated.View
          style={[
            styles.fill,
            {
              width: animatedWidth,
              backgroundColor: barColor,
            },
          ]}
        />
      </View>

      {priceDropDelta > 0 ? (
        <Animated.View style={[styles.dropPill, { opacity: flashAnim }]}>
          <Text style={styles.dropText}>
            Live tier unlocked: price dropped by ₹{priceDropDelta}/{unit}!
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginBottom: 10 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  tierText: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  pctText: { fontSize: 12, fontWeight: '800' },
  track: {
    height: 10,
    backgroundColor: '#E2E8F0',
    borderRadius: RADIUS.full,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: RADIUS.full,
  },
  dropPill: {
    marginTop: 7,
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  dropText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primaryDark,
  },
});
