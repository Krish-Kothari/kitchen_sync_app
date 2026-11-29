import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS, RADIUS } from '../theme/colors';

export default function OfflineSyncBanner({
  isOnline,
  pendingCount,
  syncing,
  onManualSync,
}) {
  if (isOnline && pendingCount === 0 && !syncing) {
    return null;
  }

  const isOfflineMode = !isOnline;
  const bg = isOfflineMode ? COLORS.warningSoft : COLORS.accentSoft;
  const textColor = isOfflineMode ? COLORS.warning : COLORS.accent;

  const message = isOfflineMode
    ? pendingCount > 0
      ? `Offline mode • ${pendingCount} queued micro-order(s) will auto-sync on reconnect`
      : 'Offline mode • Pool joins will queue locally with idempotency protection'
    : syncing
    ? `Syncing ${pendingCount} queued micro-order(s) to hub...`
    : `${pendingCount} queued order(s) ready to sync`;

  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      <Text style={[styles.text, { color: textColor }]} numberOfLines={2}>
        {message}
      </Text>

      {syncing ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : isOnline && pendingCount > 0 && onManualSync ? (
        <Pressable accessibilityRole="button" onPress={onManualSync} style={styles.syncBtn}>
          <Text style={styles.syncBtnText}>Sync Now</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
    gap: 10,
  },
  text: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
  syncBtn: {
    backgroundColor: COLORS.accent,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
  },
  syncBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
});
