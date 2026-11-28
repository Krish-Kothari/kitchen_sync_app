import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Circle, Marker } from 'react-native-maps';
import { COLORS, RADIUS } from '../theme/colors';

function getPoolTheme(pool, isSelected) {
  if (pool.status === 'EXTENDED') {
    return {
      stroke: isSelected ? 'rgba(180, 83, 9, 0.95)' : 'rgba(180, 83, 9, 0.65)',
      fill: isSelected ? 'rgba(245, 158, 11, 0.22)' : 'rgba(245, 158, 11, 0.11)',
      badgeBg: COLORS.warning,
    };
  }
  if (pool.moqReached) {
    return {
      stroke: isSelected ? 'rgba(21, 128, 61, 0.95)' : 'rgba(21, 128, 61, 0.65)',
      fill: isSelected ? 'rgba(21, 128, 61, 0.22)' : 'rgba(21, 128, 61, 0.11)',
      badgeBg: COLORS.primary,
    };
  }
  return {
    stroke: isSelected ? 'rgba(2, 132, 199, 0.95)' : 'rgba(2, 132, 199, 0.65)',
    fill: isSelected ? 'rgba(2, 132, 199, 0.22)' : 'rgba(2, 132, 199, 0.10)',
    badgeBg: COLORS.accent,
  };
}

export default function PoolCircleOverlay({ pool, isSelected = false, onSelect }) {
  const center = {
    latitude: Number(pool.centerLatitude),
    longitude: Number(pool.centerLongitude),
  };

  const theme = getPoolTheme(pool, isSelected);
  const shortName = (pool.commodity?.name || 'Pool').split(' ').slice(0, 2).join(' ');
  const unitPrice = pool.pricing?.unitPrice ?? pool.currentUnitPrice;
  const unit = pool.commodity?.unit || 'kg';

  return (
    <>
      <Circle
        center={center}
        radius={Number(pool.radiusMeters) || 3000}
        strokeWidth={isSelected ? 2.5 : 1.5}
        strokeColor={theme.stroke}
        fillColor={theme.fill}
      />

      <Marker
        coordinate={center}
        onPress={() => onSelect && onSelect(pool)}
        zIndex={isSelected ? 20 : 10}
      >
        <View
          style={[
            styles.pinContainer,
            { borderColor: theme.badgeBg },
            isSelected && styles.pinSelected,
          ]}
        >
          <View style={[styles.pinHeader, { backgroundColor: theme.badgeBg }]}>
            <Text style={styles.pinFillText} numberOfLines={1}>
              {pool.fillPercent ?? 0}% MOQ
            </Text>
          </View>
          <View style={styles.pinBody}>
            <Text style={styles.pinTitle} numberOfLines={1}>
              {shortName}
            </Text>
            <Text style={styles.pinPrice}>
              ₹{unitPrice}/{unit} • {pool.participantsCount || 1}k
            </Text>
          </View>
        </View>
      </Marker>
    </>
  );
}

const styles = StyleSheet.create({
  pinContainer: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    overflow: 'hidden',
    minWidth: 108,
    maxWidth: 144,
    elevation: 4,
    shadowColor: '#0F172A',
    shadowOpacity: 0.16,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  pinSelected: {
    borderWidth: 2.5,
    transform: [{ scale: 1.05 }],
  },
  pinHeader: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignItems: 'center',
  },
  pinFillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  pinBody: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    alignItems: 'center',
  },
  pinTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  pinPrice: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primaryDark,
    marginTop: 1,
  },
});
