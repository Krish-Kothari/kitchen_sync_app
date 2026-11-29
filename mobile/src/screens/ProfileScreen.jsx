import React from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { PrimaryButton, SecondaryButton, SectionCard, StatusBadge } from '../components/UIKit';
import { COLORS } from '../theme/colors';

export default function ProfileScreen({ navigation }) {
  const { kitchen, logout } = useAuth();

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <SectionCard style={styles.profileCard}>
          <StatusBadge label={kitchen?.isVerified ? 'LOCATION VERIFIED' : 'LOCATION PENDING'} variant={kitchen?.isVerified ? 'success' : 'warning'} />
          <Text style={styles.name}>{kitchen?.name || 'Kitchen Hub'}</Text>
          <Text style={styles.owner}>{kitchen?.ownerName}</Text>
          <Text style={styles.detail}>{kitchen?.address}</Text>
          <Text style={styles.detail}>{kitchen?.locality}</Text>
        </SectionCard>

        <SectionCard style={styles.actions}>
          <Text style={styles.sectionTitle}>Account & Device</Text>
          <SecondaryButton title="Update Kitchen Pin" onPress={() => navigation.navigate('UpdateLocation')} />
          <PrimaryButton title="Sign Out" onPress={logout} style={styles.signOut} />
        </SectionCard>

        <View style={styles.about}>
          <Text style={styles.aboutTitle}>CloudPool Hub</Text>
          <Text style={styles.aboutText}>Micro-order wholesale aggregation within a 3 km kitchen radius.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 36 },
  profileCard: { marginBottom: 14 },
  name: { color: COLORS.textPrimary, fontSize: 22, fontWeight: '900', marginTop: 12 },
  owner: { color: COLORS.textSecondary, fontSize: 14, marginTop: 3, marginBottom: 10 },
  detail: { color: COLORS.textPrimary, fontSize: 13, marginTop: 3 },
  actions: { marginBottom: 14 },
  sectionTitle: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '800', marginBottom: 10 },
  signOut: { marginTop: 10, backgroundColor: COLORS.danger },
  about: { alignItems: 'center', padding: 18 },
  aboutTitle: { color: COLORS.textPrimary, fontSize: 13, fontWeight: '800' },
  aboutText: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center', marginTop: 4 },
});
