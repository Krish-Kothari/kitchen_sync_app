import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  SafeAreaView,
  StyleSheet,
  Text,
  Pressable,
  View,
} from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import * as Location from 'expo-location';
import { useAuth } from '../context/AuthContext';
import { poolApi } from '../services/api';
import { enqueuePoolJoin, isLikelyNetworkFailure } from '../services/offlineQueue';
import { generateIdempotencyKey } from '../utils/uuid';
import useDebouncedCallback from '../hooks/useDebouncedCallback';
import useHubSocket from '../hooks/useHubSocket';
import useNetworkSync from '../hooks/useNetworkSync';
import OfflineSyncBanner from '../components/OfflineSyncBanner';
import PoolCircleOverlay from '../components/PoolCircleOverlay';
import PoolDetailSheet from '../components/PoolDetailSheet';
import { ErrorBanner, SecondaryButton, StatusBadge } from '../components/UIKit';
import { COLORS, RADIUS } from '../theme/colors';

const DEFAULT_COORDS = { latitude: 18.5074, longitude: 73.8077 };
const RADIUS_OPTIONS = [3000, 5000];
const MIN_PAN_DELTA_DEGREES = 0.003;
const MAX_FETCH_ZOOM_DELTA = 0.32;

const PUNE_LOCALITY_HUBS = [
  { name: 'Kothrud', latitude: 18.5074, longitude: 73.8077 },
  { name: 'Karve Nagar', latitude: 18.4962, longitude: 73.8165 },
  { name: 'Erandwane', latitude: 18.5118, longitude: 73.8286 },
  { name: 'Bavdhan', latitude: 18.5135, longitude: 73.7705 },
  { name: 'Baner', latitude: 18.559, longitude: 73.7868 },
  { name: 'Viman Nagar', latitude: 18.5679, longitude: 73.9143 },
];

export default function PoolMapScreen({ route, navigation }) {
  const { kitchen } = useAuth();
  const mapRef = useRef(null);
  const lastFetchedCenterRef = useRef(null);
  const requestSeqRef = useRef(0);

  const initialCenter = {
    latitude: Number(kitchen?.latitude) || DEFAULT_COORDS.latitude,
    longitude: Number(kitchen?.longitude) || DEFAULT_COORDS.longitude,
  };

  const [kitchenCoords, setKitchenCoords] = useState(initialCenter);
  const [activeHubName, setActiveHubName] = useState(kitchen?.locality || 'Kothrud');
  const [radiusMeters, setRadiusMeters] = useState(3000);
  const [pools, setPools] = useState([]);
  const [selectedPool, setSelectedPool] = useState(null);
  const [liveToast, setLiveToast] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [hubPickerVisible, setHubPickerVisible] = useState(false);
  const [zoomWarning, setZoomWarning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshingArea, setRefreshingArea] = useState(false);
  const [locating, setLocating] = useState(false);
  const [joiningPool, setJoiningPool] = useState(false);
  const [error, setError] = useState('');

  const showLiveToast = useCallback((text) => {
    setLiveToast(text);
    setTimeout(() => {
      setLiveToast((current) => (current === text ? '' : current));
    }, 4000);
  }, []);

  const { isOnline, pendingCount, syncing, flushQueue } = useNetworkSync({
    onOrderSynced: ({ item, result }) => {
      if (result?.pool) {
        setPools((prev) =>
          prev.map((p) => (p.id === result.pool.id ? { ...p, ...result.pool } : p))
        );
      }
      showLiveToast(`Synced queued order: +${item.quantityWeight} ${item.unit} ${item.commodityName}`);
    },
    onOrderDropped: ({ item, error: dropErr }) => {
      Alert.alert(
        'Queued Order Could Not Complete',
        `${item.commodityName} (${item.quantityWeight} ${item.unit}): ${dropErr.message}`
      );
    },
  });

  const { connected: socketConnected } = useHubSocket({
    onPoolCreated: ({ pool }) => {
      if (!pool) return;
      setPools((prev) => (prev.some((p) => p.id === pool.id) ? prev : [pool, ...prev]));
      showLiveToast(`New ${pool.hubLocality} pool: ${pool.commodity?.name}`);
    },
    onPoolUpdated: ({ pool, tierTransition }) => {
      if (!pool) return;
      setPools((prev) =>
        prev.some((p) => p.id === pool.id)
          ? prev.map((p) => (p.id === pool.id ? { ...p, ...pool } : p))
          : prev
      );
      setSelectedPool((prev) => (prev?.id === pool.id ? { ...prev, ...pool } : prev));
      if (tierTransition?.tierUpgraded) {
        showLiveToast(
          `${pool.commodity?.name} dropped to ₹${tierTransition.newUnitPrice}/${pool.commodity?.unit || 'kg'}!`
        );
      }
    },
    onReconnectResync: () => {
      fetchPools(kitchenCoords.latitude, kitchenCoords.longitude, radiusMeters, { silent: true });
    },
  });

  const fetchPools = useCallback(
    async (lat, lng, radius = radiusMeters, { silent = false } = {}) => {
      const seq = ++requestSeqRef.current;
      setError('');
      if (silent) setRefreshingArea(true);
      else setLoading(true);

      try {
        const data = await poolApi.getNearby({
          latitude: lat,
          longitude: lng,
          radiusMeters: radius,
        });

        if (seq !== requestSeqRef.current) return;

        lastFetchedCenterRef.current = { latitude: lat, longitude: lng };
        const nextPools = data.pools || [];
        setPools(nextPools);

        setSelectedPool((prev) =>
          prev ? nextPools.find((p) => p.id === prev.id) || null : null
        );
      } catch (err) {
        if (seq === requestSeqRef.current) {
          setError(err.message);
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshingArea(false);
        }
      }
    },
    [radiusMeters]
  );

  useEffect(() => {
    fetchPools(kitchenCoords.latitude, kitchenCoords.longitude, radiusMeters);
  }, [fetchPools, kitchenCoords.latitude, kitchenCoords.longitude, radiusMeters]);

  useEffect(() => {
    const focusPoolId = route?.params?.focusPoolId;
    if (!focusPoolId || pools.length === 0) return;
    const pool = pools.find((item) => item.id === focusPoolId);
    if (pool) handleSelectPool(pool);
  }, [route?.params?.focusPoolId, pools]);

  const debouncedRegionFetch = useDebouncedCallback((region) => {
    // Prevent wide city-level zoom-outs from querying irrelevant distant hubs
    if (region.latitudeDelta > MAX_FETCH_ZOOM_DELTA || region.longitudeDelta > MAX_FETCH_ZOOM_DELTA) {
      setZoomWarning(true);
      return;
    }
    setZoomWarning(false);

    const prev = lastFetchedCenterRef.current;
    if (prev) {
      const movedLat = Math.abs(region.latitude - prev.latitude);
      const movedLng = Math.abs(region.longitude - prev.longitude);
      if (movedLat < MIN_PAN_DELTA_DEGREES && movedLng < MIN_PAN_DELTA_DEGREES) {
        return;
      }
    }

    fetchPools(
      Number(region.latitude.toFixed(5)),
      Number(region.longitude.toFixed(5)),
      radiusMeters,
      { silent: true }
    );
  }, 400);

  function handleSelectLocalityHub(hub) {
    setHubPickerVisible(false);
    setActiveHubName(hub.name);
    setKitchenCoords({ latitude: hub.latitude, longitude: hub.longitude });
    setZoomWarning(false);

    mapRef.current?.animateToRegion(
      {
        latitude: hub.latitude,
        longitude: hub.longitude,
        latitudeDelta: radiusMeters > 3000 ? 0.1 : 0.07,
        longitudeDelta: radiusMeters > 3000 ? 0.1 : 0.07,
      },
      400
    );
    fetchPools(hub.latitude, hub.longitude, radiusMeters, { silent: true });
  }

  function handleSelectPool(pool) {
    setSelectedPool(pool);
    mapRef.current?.animateToRegion(
      {
        latitude: Number(pool.centerLatitude),
        longitude: Number(pool.centerLongitude),
        latitudeDelta: 0.065,
        longitudeDelta: 0.065,
      },
      350
    );
  }

  async function handleJoinPool(pool, quantityWeight) {
    const idempotencyKey = generateIdempotencyKey('join');
    const unit = pool.commodity?.unit || 'kg';

    if (!isOnline) {
      await enqueuePoolJoin({
        poolId: pool.id,
        commodityName: pool.commodity?.name,
        hubLocality: pool.hubLocality,
        unit,
        quantityWeight,
        idempotencyKey,
      });
      setSelectedPool(null);
      Alert.alert(
        'Saved to Offline Queue',
        `Your +${quantityWeight} ${unit} order for ${pool.commodity?.name} is queued safely and will submit automatically when signal returns.`
      );
      return;
    }

    setJoiningPool(true);
    try {
      const data = await poolApi.joinPool(pool.id, quantityWeight, idempotencyKey);
      const updated = data.pool;

      setPools((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setSelectedPool(null);

      const title = data.tierTransition?.tierUpgraded
        ? `Unlocked ${data.tierTransition.newTierName}!`
        : 'Joined Wholesale Pool';

      const body = data.tierTransition?.tierUpgraded
        ? `Added ${quantityWeight} ${unit}. Pool price dropped to ₹${data.tierTransition.newUnitPrice}/${unit} for every kitchen in ${updated.hubLocality}.`
        : `Added ${quantityWeight} ${unit} of ${updated.commodity?.name}. Live pool rate is ₹${updated.currentUnitPrice}/${unit}.`;

      Alert.alert(title, body, [
        { text: 'Stay on Map', style: 'cancel' },
        { text: 'View My Orders', onPress: () => navigation.navigate('Orders') },
      ]);
    } catch (err) {
      if (isLikelyNetworkFailure(err)) {
        await enqueuePoolJoin({
          poolId: pool.id,
          commodityName: pool.commodity?.name,
          hubLocality: pool.hubLocality,
          unit,
          quantityWeight,
          idempotencyKey,
        });
        setSelectedPool(null);
        Alert.alert(
          'Connection Interrupted — Order Queued',
          `Saved +${quantityWeight} ${unit} with idempotency protection. It will retry automatically with zero double-charging.`
        );
        return;
      }

      const fallback = err.details?.nearestFallbackPool;
      if (err.status === 409 && fallback) {
        Alert.alert(
          'Pool Capacity Reached',
          `${err.message}\n\nNearest open pool: ${fallback.hubLocality} (${(
            fallback.distanceMeters / 1000
          ).toFixed(2)} km away, ₹${fallback.currentUnitPrice}/${fallback.commodity?.unit || 'kg'}).`,
          [
            { text: 'Dismiss', style: 'cancel' },
            {
              text: 'Switch to Fallback Pool',
              onPress: () => {
                setPools((prev) =>
                  prev.some((p) => p.id === fallback.id) ? prev : [...prev, fallback]
                );
                handleSelectPool(fallback);
              },
            },
          ]
        );
      } else {
        Alert.alert('Could Not Join Pool', err.message);
      }
    } finally {
      setJoiningPool(false);
    }
  }

  async function handleRecenterGPS() {
    setLocating(true);
    setError('');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setPermissionDenied(true);
        setHubPickerVisible(true);
        return;
      }

      setPermissionDenied(false);
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const target = {
        latitude: Number(pos.coords.latitude.toFixed(6)),
        longitude: Number(pos.coords.longitude.toFixed(6)),
      };

      setKitchenCoords(target);
      setActiveHubName(kitchen?.locality || 'Live GPS');
      setZoomWarning(false);

      mapRef.current?.animateToRegion(
        {
          ...target,
          latitudeDelta: radiusMeters > 3000 ? 0.11 : 0.075,
          longitudeDelta: radiusMeters > 3000 ? 0.11 : 0.075,
        },
        450
      );
      fetchPools(target.latitude, target.longitude, radiusMeters, { silent: true });
    } catch (_err) {
      setPermissionDenied(true);
      setHubPickerVisible(true);
    } finally {
      setLocating(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={{
          ...initialCenter,
          latitudeDelta: 0.075,
          longitudeDelta: 0.075,
        }}
        minZoomLevel={11}
        maxZoomLevel={18}
        showsUserLocation={!permissionDenied}
        showsMyLocationButton={false}
        onRegionChangeComplete={debouncedRegionFetch}
      >
        <Marker
          coordinate={kitchenCoords}
          title={kitchen?.name || 'Your Kitchen'}
          description={`${activeHubName} • Active Hub Pin`}
          pinColor={COLORS.primaryDark}
        />

        {pools.map((pool) => (
          <PoolCircleOverlay
            key={pool.id}
            pool={pool}
            isSelected={selectedPool?.id === pool.id}
            onSelect={handleSelectPool}
          />
        ))}
      </MapView>

      <View style={styles.topHud}>
        <View style={styles.hudRow}>
          <View style={styles.hudLeft}>
            <View
              style={[
                styles.liveDot,
                { backgroundColor: socketConnected ? COLORS.primary : COLORS.textMuted },
              ]}
            />
            <StatusBadge
              label={`${pools.length} pools • ${activeHubName}`}
              variant="success"
            />
          </View>

          <View style={styles.radiusToggle}>
            {RADIUS_OPTIONS.map((r) => {
              const active = radiusMeters === r;
              return (
                <Pressable
                  key={r}
                  onPress={() => setRadiusMeters(r)}
                  style={[styles.radiusChip, active && styles.radiusChipActive]}
                >
                  <Text style={[styles.radiusText, active && styles.radiusTextActive]}>
                    {r / 1000} km
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <OfflineSyncBanner
          isOnline={isOnline}
          pendingCount={pendingCount}
          syncing={syncing}
          onManualSync={flushQueue}
        />

        {permissionDenied ? (
          <Pressable
            onPress={() => setHubPickerVisible(true)}
            style={styles.fallbackBanner}
          >
            <Text style={styles.fallbackText}>
              GPS permission unavailable — Tap here to switch Pune hub manually
            </Text>
          </Pressable>
        ) : null}

        {zoomWarning ? (
          <View style={styles.zoomBanner}>
            <Text style={styles.zoomText}>Zoom closer to scan active 3 km micro-order pools</Text>
          </View>
        ) : null}

        {liveToast ? (
          <View style={styles.toastBanner}>
            <Text style={styles.toastText}>{liveToast}</Text>
          </View>
        ) : null}

        <ErrorBanner message={error} />
      </View>

      <View style={styles.bottomControls}>
        <Pressable
          onPress={() => setHubPickerVisible(true)}
          style={styles.hubBtn}
        >
          <Text style={styles.recenterText}>Switch Hub</Text>
        </Pressable>

        <Pressable
          onPress={handleRecenterGPS}
          disabled={locating}
          style={styles.recenterBtn}
        >
          {locating ? (
            <ActivityIndicator size="small" color={COLORS.primary} />
          ) : (
            <Text style={styles.recenterText}>Re-center GPS</Text>
          )}
        </Pressable>
      </View>

      {loading || refreshingArea ? (
        <View style={styles.loadingPill}>
          <ActivityIndicator size="small" color={COLORS.primary} />
          <Text style={styles.loadingText}>
            {loading ? 'Scanning local mandi pools...' : 'Updating map area...'}
          </Text>
        </View>
      ) : null}

      <Modal
        visible={hubPickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setHubPickerVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Select Pune Micro-Hub</Text>
            <Text style={styles.modalSub}>
              Browse nearby wholesale pools without GPS permissions.
            </Text>

            {PUNE_LOCALITY_HUBS.map((hub) => {
              const active = activeHubName === hub.name;
              return (
                <Pressable
                  key={hub.name}
                  onPress={() => handleSelectLocalityHub(hub)}
                  style={[styles.hubOption, active && styles.hubOptionActive]}
                >
                  <Text style={[styles.hubOptionName, active && styles.hubOptionNameActive]}>
                    {hub.name}
                  </Text>
                  <Text style={styles.hubOptionCoords}>
                    {hub.latitude.toFixed(4)}, {hub.longitude.toFixed(4)}
                  </Text>
                </Pressable>
              );
            })}

            <SecondaryButton
              title="Close"
              onPress={() => setHubPickerVisible(false)}
              style={styles.modalCloseBtn}
            />
          </View>
        </View>
      </Modal>

      <PoolDetailSheet
        pool={selectedPool}
        visible={Boolean(selectedPool)}
        onClose={() => setSelectedPool(null)}
        onJoinPool={handleJoinPool}
        joining={joiningPool}
        onCutoffExpired={() =>
          fetchPools(kitchenCoords.latitude, kitchenCoords.longitude, radiusMeters, {
            silent: true,
          })
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  map: { flex: 1 },
  topHud: {
    position: 'absolute',
    top: 12,
    left: 14,
    right: 14,
  },
  hudRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  hudLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  liveDot: { width: 9, height: 9, borderRadius: 999 },
  radiusToggle: { flexDirection: 'row', gap: 6 },
  radiusChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  radiusChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  radiusText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  radiusTextActive: { color: '#FFFFFF' },
  fallbackBanner: {
    backgroundColor: COLORS.warningSoft,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
  },
  fallbackText: { fontSize: 12, fontWeight: '700', color: COLORS.warning },
  zoomBanner: {
    backgroundColor: COLORS.accentSoft,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  zoomText: { fontSize: 12, fontWeight: '700', color: COLORS.accent },
  toastBanner: {
    backgroundColor: '#0F172A',
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 8,
  },
  toastText: { color: '#DCFCE7', fontSize: 13, fontWeight: '700' },
  bottomControls: {
    position: 'absolute',
    right: 16,
    bottom: 24,
    flexDirection: 'row',
    gap: 10,
  },
  hubBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.full,
    paddingHorizontal: 14,
    paddingVertical: 11,
    elevation: 4,
    shadowColor: '#0F172A',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  recenterBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.full,
    paddingHorizontal: 16,
    paddingVertical: 11,
    elevation: 4,
    shadowColor: '#0F172A',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  recenterText: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary },
  loadingPill: {
    position: 'absolute',
    bottom: 24,
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.full,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  loadingText: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: 30,
  },
  modalTitle: { fontSize: 19, fontWeight: '800', color: COLORS.textPrimary },
  modalSub: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4, marginBottom: 14 },
  hubOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  hubOptionActive: {
    backgroundColor: COLORS.primarySoft,
    borderColor: COLORS.primary,
  },
  hubOptionName: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
  hubOptionNameActive: { color: COLORS.primaryDark },
  hubOptionCoords: { fontSize: 12, color: COLORS.textSecondary },
  modalCloseBtn: { marginTop: 8 },
});
