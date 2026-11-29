import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from '../context/AuthContext';
import { ErrorBanner, FormInput, PrimaryButton, SecondaryButton } from '../components/UIKit';
import { COLORS } from '../theme/colors';

export default function RegisterScreen({ navigation }) {
  const { register } = useAuth();
  const [form, setForm] = useState({ name: '', ownerName: '', email: '', phone: '', password: '', address: '', locality: '' });
  const [coords, setCoords] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function locateKitchen() {
    setError('');
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('Location permission was denied. Enter an exact address or enable location to continue.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoords(position.coords);
    } catch (_err) {
      setError('Could not access this device location. You can try again.');
    } finally {
      setLocating(false);
    }
  }

  async function handleRegister() {
    setError('');
    for (const key of ['name', 'ownerName', 'email', 'phone', 'password', 'address', 'locality']) {
      if (!String(form[key]).trim()) {
        setError('Complete all required kitchen registration fields.');
        return;
      }
    }
    if (!coords) {
      setError('Use “Get Kitchen Location” so this account can join nearby pools.');
      return;
    }
    try {
      setSubmitting(true);
      await register({ ...form, latitude: coords.latitude, longitude: coords.longitude });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Register your kitchen</Text>
          <Text style={styles.subtitle}>Create an account for pooled mandi procurement.</Text>
          <ErrorBanner message={error} />
          <View style={styles.row}>
            <FormInput label="Kitchen Name" value={form.name} onChangeText={(v) => updateField('name', v)} containerStyle={styles.half} />
            <FormInput label="Owner Name" value={form.ownerName} onChangeText={(v) => updateField('ownerName', v)} containerStyle={styles.half} />
          </View>
          <FormInput label="Email" value={form.email} onChangeText={(v) => updateField('email', v)} keyboardType="email-address" autoCapitalize="none" />
          <FormInput label="Phone" value={form.phone} onChangeText={(v) => updateField('phone', v)} keyboardType="phone-pad" />
          <FormInput label="Password (6+ characters)" value={form.password} onChangeText={(v) => updateField('password', v)} secureTextEntry />
          <FormInput label="Address" value={form.address} onChangeText={(v) => updateField('address', v)} />
          <FormInput label="Locality" value={form.locality} onChangeText={(v) => updateField('locality', v)} />
          <SecondaryButton title={coords ? `Location Captured (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})` : 'Get Kitchen Location'} onPress={locateKitchen} loading={locating} />
          <PrimaryButton title="Create Account" onPress={handleRegister} loading={submitting} style={styles.submit} />
          <SecondaryButton title="Back to Sign In" onPress={() => navigation.goBack()} style={styles.back} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 20, paddingBottom: 40 },
  title: { color: COLORS.textPrimary, fontSize: 26, fontWeight: '900' },
  subtitle: { color: COLORS.textSecondary, fontSize: 14, marginTop: 5, marginBottom: 18 },
  row: { flexDirection: 'row', gap: 10 },
  half: { flex: 1 },
  submit: { marginTop: 12 },
  back: { marginTop: 10 },
});
