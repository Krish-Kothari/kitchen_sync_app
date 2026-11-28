import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { COLORS, RADIUS } from '../theme/colors';

function computeRemainingMs(cutoffAt) {
  if (!cutoffAt) return 0;
  const targetMs = new Date(cutoffAt).getTime();
  if (Number.isNaN(targetMs)) return 0;
  return Math.max(0, targetMs - Date.now());
}

function formatDuration(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }
  return `${pad(minutes)}m ${pad(seconds)}s`;
}

export default function CountdownTimer({ cutoffAt, onExpire, compact = false }) {
  const [remainingMs, setRemainingMs] = useState(() => computeRemainingMs(cutoffAt));

  useEffect(() => {
    setRemainingMs(computeRemainingMs(cutoffAt));
    let expiredNotified = false;

    const intervalId = setInterval(() => {
      const next = computeRemainingMs(cutoffAt);
      setRemainingMs(next);
      if (next === 0 && !expiredNotified) {
        expiredNotified = true;
        clearInterval(intervalId);
        if (typeof onExpire === 'function') {
          onExpire();
        }
      }
    }, 1000);

    return () => clearInterval(intervalId);
  }, [cutoffAt, onExpire]);

  const isExpired = remainingMs <= 0;
  const isUrgent = !isExpired && remainingMs <= 30 * 60 * 1000;

  const palette = isExpired
    ? { bg: COLORS.dangerSoft, text: COLORS.danger, dot: COLORS.danger }
    : isUrgent
    ? { bg: COLORS.warningSoft, text: COLORS.warning, dot: COLORS.warning }
    : { bg: COLORS.accentSoft, text: COLORS.accent, dot: COLORS.accent };

  return (
    <View
      style={[
        styles.pill,
        compact && styles.pillCompact,
        { backgroundColor: palette.bg },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: palette.dot }]} />
      <Text style={[styles.text, compact && styles.textCompact, { color: palette.text }]}>
        {isExpired ? 'Cutoff Reached' : `Closes in ${formatDuration(remainingMs)}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    gap: 6,
  },
  pillCompact: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  text: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  textCompact: {
    fontSize: 11,
  },
});
