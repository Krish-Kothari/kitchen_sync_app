import React, { useState } from 'react';
import {
  Alert,
  Linking,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { deliveryApi } from '../services/api';
import {
  ErrorBanner,
  FormInput,
  PrimaryButton,
  SecondaryButton,
  SectionCard,
  StatusBadge,
} from '../components/UIKit';
import { COLORS, RADIUS } from '../theme/colors';

export default function DeliveryScanScreen({ route, navigation }) {
  const prefillOrder = route?.params?.order || null;
  const [permission, requestPermission] = useCameraPermissions();

  const [scannedQr, setScannedQr] = useState(prefillOrder?.deliveryQrCode || '');
  const [receivedWeight, setReceivedWeight] = useState(
    prefillOrder?.quantityWeight ? String(prefillOrder.quantityWeight) : ''
  );
  const [scanLocked, setScanLocked] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [verifiedReceipt, setVerifiedReceipt] = useState(null);

  function handleBarcodeScanned({ data }) {
    if (scanLocked || !data) return;
    setScanLocked(true);
    setScannedQr(String(data).trim());
    setError('');
  }

  async function handleConfirmHandoff() {
    setError('');
    const code = scannedQr.trim();
    if (!code) {
      setError('Scan a delivery crate QR code or paste the delivery token.');
      return;
    }

    if (receivedWeight.trim()) {
      const numericWeight = Number(receivedWeight);
      if (!Number.isFinite(numericWeight) || numericWeight <= 0) {
        setError('Received weight must be a positive number.');
        return;
      }
    }

    try {
      setVerifying(true);
      const res = await deliveryApi.verifyHandoff({
        qrCode: code,
        receivedWeight: receivedWeight.trim() || undefined,
      });

      setVerifiedReceipt(res);
      Alert.alert(
        res.alreadyDelivered ? 'Already Verified' : 'Delivery Settled',
        `${res.subOrder.commodityName}: ${res.subOrder.quantityWeight} ${res.subOrder.unit} confirmed at ₹${res.subOrder.unitPriceLocked}/${res.subOrder.unit}. Total settled: ₹${res.subOrder.totalAmount}.`,
        [
          {
            text: 'Back to Orders',
            onPress: () => navigation.goBack(),
          },
        ]
      );
    } catch (err) {
      setError(err.message);
      setScanLocked(false);
    } finally {
      setVerifying(false);
    }
  }

  const cameraGranted = Boolean(permission?.granted);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <StatusBadge label="MILK-RUN QR HANDOFF" variant="info" />
        <Text style={styles.title}>Verify Wholesale Delivery</Text>
        <Text style={styles.subtitle}>
          Scan the QR tag on the delivery crate to confirm received weight and settle your split micro-invoice.
        </Text>

        <ErrorBanner message={error} />

        <View style={styles.cameraContainer}>
          {cameraGranted ? (
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={scanLocked ? undefined : handleBarcodeScanned}
            >
              <View style={styles.reticleOverlay}>
                <View style={[styles.reticleBox, scanLocked && styles.reticleLocked]} />
                <Text style={styles.reticleHint}>
                  {scanLocked ? 'QR Captured — Confirm Below' : 'Align crate QR inside frame'}
                </Text>
              </View>
            </CameraView>
          ) : (
            <View style={styles.permissionBox}>
              <Text style={styles.permissionTitle}>Camera Access Needed</Text>
              <Text style={styles.permissionText}>
                Grant camera permission to scan crate QR codes, or enter the delivery token manually below.
              </Text>
              <PrimaryButton
                title="Enable Camera Scanner"
                onPress={requestPermission}
                style={styles.permBtn}
              />
              {permission?.canAskAgain === false ? (
                <SecondaryButton
                  title="Open Device Settings"
                  onPress={() => Linking.openSettings()}
                  style={styles.permBtn}
                />
              ) : null}
            </View>
          )}
        </View>

        {scanLocked ? (
          <SecondaryButton
            title="Scan a Different QR Code"
            onPress={() => {
              setScanLocked(false);
              setScannedQr('');
            }}
            style={styles.rescanBtn}
          />
        ) : null}

        <SectionCard style={styles.card}>
          <FormInput
            label="Delivery QR Token"
            placeholder="Scan QR or paste sub-order delivery UUID"
            autoCapitalize="none"
            autoCorrect={false}
            value={scannedQr}
            onChangeText={setScannedQr}
          />

          <FormInput
            label="Measured Received Weight (kg / L)"
            placeholder="Optional scale check (e.g., 15)"
            keyboardType="numeric"
            value={receivedWeight}
            onChangeText={setReceivedWeight}
          />

          <PrimaryButton
            title="Confirm Weight & Settle Invoice"
            onPress={handleConfirmHandoff}
            loading={verifying}
          />
        </SectionCard>

        {verifiedReceipt ? (
          <SectionCard style={styles.receiptCard}>
            <StatusBadge label="DELIVERED & SETTLED" variant="success" />
            <Text style={styles.receiptTitle}>{verifiedReceipt.subOrder.commodityName}</Text>
            <Text style={styles.receiptLine}>
              Final Locked Rate: ₹{verifiedReceipt.subOrder.unitPriceLocked}/{verifiedReceipt.subOrder.unit}
            </Text>
            <Text style={styles.receiptLine}>
              Settled Payable: ₹{verifiedReceipt.subOrder.totalAmount} (Saved ₹
              {verifiedReceipt.subOrder.savingsAmount})
            </Text>
            {verifiedReceipt.poolCompleted ? (
              <Text style={styles.poolDoneNote}>
                All stops in this milk-run are complete. Pool marked COMPLETED.
              </Text>
            ) : null}
          </SectionCard>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { padding: 20, paddingBottom: 36 },
  title: { fontSize: 24, fontWeight: '800', color: COLORS.textPrimary, marginTop: 10 },
  subtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 6,
    marginBottom: 14,
    lineHeight: 19,
  },
  cameraContainer: {
    height: 240,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  camera: { flex: 1 },
  reticleOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.25)',
  },
  reticleBox: {
    width: 150,
    height: 150,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  reticleLocked: {
    borderColor: '#4ADE80',
  },
  reticleHint: {
    marginTop: 12,
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  permissionBox: {
    flex: 1,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  permissionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 6 },
  permissionText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: 14,
    lineHeight: 18,
  },
  permBtn: { width: '100%' },
  rescanBtn: { marginBottom: 14 },
  card: { marginBottom: 16 },
  receiptCard: {
    backgroundColor: COLORS.primarySoft,
    borderColor: COLORS.primary,
  },
  receiptTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 8,
    marginBottom: 4,
  },
  receiptLine: { fontSize: 13, fontWeight: '600', color: COLORS.primaryDark, marginBottom: 3 },
  poolDoneNote: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary, marginTop: 6 },
});
