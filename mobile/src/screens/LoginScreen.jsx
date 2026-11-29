import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { ErrorBanner, FormInput, PrimaryButton, SecondaryButton } from '../components/UIKit';
import { COLORS } from '../theme/colors';

export default function LoginScreen({ navigation }) {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleLogin() {
    setError('');
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    try {
      setSubmitting(true);
      await login(email.trim(), password);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.content}>
        <View>
          <Text style={styles.brand}>CloudPool</Text>
          <Text style={styles.title}>Welcome back</Text>
          <Text style={styles.subtitle}>Sign in to your kitchen procurement hub.</Text>
        </View>

        <View style={styles.form}>
          <ErrorBanner message={error} />
          <FormInput label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          <FormInput label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
          <PrimaryButton title="Sign In" onPress={handleLogin} loading={submitting} />
          <SecondaryButton title="Create a Kitchen Account" onPress={() => navigation.navigate('Register')} style={styles.register} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  content: { flex: 1, justifyContent: 'center', padding: 24 },
  brand: { color: COLORS.primary, fontSize: 16, fontWeight: '900', letterSpacing: 1 },
  title: { color: COLORS.textPrimary, fontSize: 30, fontWeight: '900', marginTop: 8 },
  subtitle: { color: COLORS.textSecondary, fontSize: 14, marginTop: 6, marginBottom: 28 },
  form: { marginTop: 8 },
  register: { marginTop: 12 },
});
