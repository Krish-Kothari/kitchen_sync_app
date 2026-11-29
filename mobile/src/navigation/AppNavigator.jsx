import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme/colors';
import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import OnboardingLocationScreen from '../screens/OnboardingLocationScreen';
import PoolMapScreen from '../screens/PoolMapScreen';
import CatalogScreen from '../screens/CatalogScreen';
import MyOrdersScreen from '../screens/MyOrdersScreen';
import AnalyticsScreen from '../screens/AnalyticsScreen';
import ProfileScreen from '../screens/ProfileScreen';
import DeliveryScanScreen from '../screens/DeliveryScanScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: COLORS.surface },
        headerTitleStyle: { fontWeight: '800', color: COLORS.textPrimary },
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}
    >
      <Tab.Screen
        name="PoolMap"
        component={PoolMapScreen}
        options={{ title: '3 km Pool Map', tabBarLabel: 'Map' }}
      />
      <Tab.Screen
        name="Catalog"
        component={CatalogScreen}
        options={{ title: 'Wholesale Catalog', tabBarLabel: 'Catalog' }}
      />
      <Tab.Screen
        name="Orders"
        component={MyOrdersScreen}
        options={{ title: 'My Pooled Orders', tabBarLabel: 'Orders' }}
      />
      <Tab.Screen
        name="Analytics"
        component={AnalyticsScreen}
        options={{ title: 'Savings Analytics', tabBarLabel: 'Savings' }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ title: 'Kitchen Hub', tabBarLabel: 'Hub' }}
      />
    </Tab.Navigator>
  );
}

export default function AppNavigator() {
  const { bootstrapping, isAuthenticated, isLocationVerified } = useAuth();

  if (bootstrapping) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.splashText}>Connecting to CloudPool Hub...</Text>
      </View>
    );
  }

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {!isAuthenticated ? (
        <>
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="Register" component={RegisterScreen} />
        </>
      ) : !isLocationVerified ? (
        <Stack.Screen name="OnboardingLocation" component={OnboardingLocationScreen} />
      ) : (
        <>
          <Stack.Screen name="MainTabs" component={MainTabs} />
          <Stack.Screen
            name="UpdateLocation"
            component={OnboardingLocationScreen}
            options={{ headerShown: true, title: 'Update Kitchen Pin' }}
          />
          <Stack.Screen
            name="DeliveryScan"
            component={DeliveryScanScreen}
            options={{ headerShown: true, title: 'QR Delivery Handoff' }}
          />
        </>
      )}
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashText: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
});
