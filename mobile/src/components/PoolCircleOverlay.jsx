import React, { memo, useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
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

function PoolCircleOverlay({ pool, isSelected = false, onSelect }) {
  const unitPrice = pool.pricing?.unitPrice ?? pool.currentUnitPrice;
  const fillPercent = pool.fillPercent ?? 0;
  const participants = pool.participantsCount || 1;
  const radiusMeters = Number(pool.radiusMeters) || 3000;

  // Android Google Maps repaints custom markers every frame if tracksViewChanges stays true.
  // Enable briefly on mount or data change, then freeze to a static bitmap to eliminate flicker.
  const [tracksViewChanges, setTracksViewChanges] = useState(true);

  useEffect(() => {
    setTracksViewChanges(true);
    const freezeDelay = Platform.OS === 'android' ? 280 : 120;
    const timer = setTimeout(() => {
      setTracksViewChanges(false);
    }, freezeDelay);
    return () => clearTimeout(timer);
  }, [fillPercent, unitPrice, participants, pool.status, isSelected]);

  const center = {
    latitude: Number(pool.centerLatitude),
    longitude: Number(pool.centerLongitude),
  };

  const theme = getPoolTheme(pool, isSelected);
  const shortName = (pool.commodity?.name || 'Pool').split(' ').slice(0, 2).join(' ');
  const unit = pool.commodity?.unit || 'kg';

  return (
    <>
      <Circle
        key={`${pool.id}_${radiusMeters}_${isSelected ? 'sel' : 'idle'}`}
        center={center}
        radius={radiusMeters}
        strokeWidth={isSelected ? 2.5 : 1.5}
        strokeColor={theme.stroke}
        fillColor={theme.fill}
      />

      <Marker
        identifier={pool.id}
        coordinate={center}
        anchor={{ x: 0.5, y: 0.5 }}
        tracksViewChanges={tracksViewChanges}
        onPress={() => onSelect && onSelect(pool)}
        zIndex={isSelected ? 20 : 10}
      >
        <View
          collapsable={false}
          style={[
            styles.pinContainer,
            { borderColor: theme.badgeBg },
            isSelected && styles.pinSelected,
          ]}
        >
          <View style={[styles.pinHeader, { backgroundColor: theme.badgeBg }]}>
            <Text style={styles.pinFillText} numberOfLines={1}>
              {fillPercent}% MOQ
            </Text>
          </View>
          <View style={styles.pinBody}>
            <Text style={styles.pinTitle} numberOfLines={1}>
              {shortName}
            </Text>
            <Text style={styles.pinPrice} numberOfLines={1}>
              ₹{unitPrice}/{unit} • {participants}k
            </Text>
          </View>
        </View>
      </Marker>
    </>
  );
}

function arePoolPropsEqual(prev, next) {
  return (
    prev.isSelected === next.isSelected &&
    prev.pool.id === next.pool.id &&
    prev.pool.status === next.pool.status &&
    prev.pool.fillPercent === next.pool.fillPercent &&
    prev.pool.radiusMeters === next.pool.radiusMeters &&
    prev.pool.participantsCount === next.pool.participantsCount &&
    prev.pool.currentUnitPrice === next.pool.currentUnitPrice &&
    prev.pool.pricing?.unitPrice === next.pool.pricing?.unitPrice
  );
}

export default memo(PoolCircleOverlay, arePoolPropsEqual);

const styles = StyleSheet.create({
  pinContainer: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    overflow: 'hidden',
    minWidth: 110,
    maxWidth: 146,
    elevation: 4,
    shadowColor: '#0F172A',
    shadowOpacity: 0.16,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  pinSelected: {
    borderWidth: 2.5,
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
