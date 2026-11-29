import React, { useState } from 'react';
import { Linking, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from '../context/AuthContext';
import { ErrorBanner, FormInput, PrimaryButton, SecondaryButton, SectionCard } from '../components/UIKit';
import { COLORS } from '../theme/colors';

export default function OnboardingLocationScreen({ route, navigation }) {
  const { verifyLocation, kitchen, refreshProfile } = useAuth();
  const [address, setAddress] = useState(kitchen?.address || '');
  const [locality, setLocality] = useState(kitchen?.locality || '');
  const [coords, setCoords] = useState(null);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const isUpdate = route?.name === 'UpdateLocation';

  async function locate() {
    setError('');
    setLocating(true);
    try {
      const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError(
          canAskAgain
            ? 'Location permission was denied. Allow location access and try again.'
            : 'Location permission is revoked. Enable it in device Settings, or keep the profile address and use a manual hub.'
        );
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoords(position.coords);
    } catch (_err) {
      setError('Could not read location. Check device location services and retry.');
    } finally {
      setLocating(false);
    }
  }

  async function saveLocation() {
    setError('');
    if (!coords) {
      setError('Capture your kitchen location before continuing.');
      return;
    }
    if (!address.trim() || !locality.trim()) {
      setError('Address and locality are required.');
      return;
    }
    try {
      setSubmitting(true);
      await verifyLocation({
        latitude: coords.latitude,
        longitude: coords.longitude,
        address: address.trim(),
        locality: locality.trim(),
      });
      await refreshProfile();
      if (isUpdate) navigation.goBack();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>
        <Text style={styles.title}>{isUpdate ? 'Update kitchen pin' : 'Verify your kitchen location'}</Text>
        <Text style={styles.subtitle}>Location is used to match wholesale pools within a 3 km radius.</Text>
        <SectionCard>
          <ErrorBanner message={error} />
          <FormInput label="Address" value={address} onChangeText={setAddress} multiline />
          <FormInput label="Locality / Hub" value={locality} onChangeText={setLocality} />
          <PrimaryButton title={coords ? `Location Captured (${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)})` : 'Get Current Location'} onPress={locate} loading={locating} />
          {error.includes('Settings') ? (
            <SecondaryButton title="Open Device Settings" onPress={() => Linking.openSettings()} style={styles.setting} />
          ) : null}
          <PrimaryButton title={isUpdate ? 'Save New Pin' : 'Verify & Continue'} onPress={saveLocation} loading={submitting} style={styles.save} />
        </SectionCard>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  content: { flex: 1, justifyContent: 'center', padding: 20 },
  title: { color: COLORS.textPrimary, fontSize: 26, fontWeight: '900', marginBottom: 6 },
  subtitle: { color: COLORS.textSecondary, fontSize: 14, lineHeight: 20, marginBottom: 18 },
  setting: { marginTop: 10 },
  save: { marginTop: 10 },
});
