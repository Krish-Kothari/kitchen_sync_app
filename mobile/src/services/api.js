import axios from 'axios';
import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const TOKEN_STORAGE_KEY = '@cloudpool_jwt_token';

function getDevelopmentApiBaseUrl() {
  if (Platform.OS === 'android') {
    const scriptUrl = NativeModules.SourceCode?.scriptURL;
    const metroHost = scriptUrl?.match(/^(?:https?:\/\/)?([^/:]+)(?::\d+)?/)?.[1];
    if (
      metroHost &&
      metroHost !== 'localhost' &&
      metroHost !== '127.0.0.1' &&
      metroHost !== '10.0.2.2'
    ) {
      return `http://${metroHost}:5000/api`;
    }
    return 'http://127.0.0.1:5000/api';
  }

  if (Platform.OS === 'ios') {
    return 'http://localhost:5000/api';
  }

  return 'http://localhost:5000/api';
}

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || getDevelopmentApiBaseUrl();

let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 12000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  async (config) => {
    const token = await AsyncStorage.getItem(TOKEN_STORAGE_KEY);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error?.response?.status;
    const isAuthRoute = error?.config?.url?.includes('/auth/');

    if (status === 401 && !isAuthRoute) {
      await AsyncStorage.removeItem(TOKEN_STORAGE_KEY);
      if (typeof unauthorizedHandler === 'function') {
        unauthorizedHandler();
      }
    }

    const connectionHint =
      Platform.OS === 'android'
        ? 'Start the backend and run `adb reverse tcp:5000 tcp:5000`.'
        : 'Start the backend and confirm this device is on the same network.';
    const message =
      error?.response?.data?.error ||
      (!error?.response
        ? `Cannot reach the CloudPool server at ${API_BASE_URL}. ${connectionHint}`
        : error?.message) ||
      'Network error. Please check your connection.';

    const enrichedError = new Error(message);
    enrichedError.status = status || 0;
    enrichedError.details = error?.response?.data?.details || null;
    return Promise.reject(enrichedError);
  }
);

export const authApi = {
  login: (payload) => api.post('/auth/login', payload).then((r) => r.data),
  register: (payload) => api.post('/auth/register', payload).then((r) => r.data),
};

export const kitchenApi = {
  getMe: () => api.get('/kitchens/me').then((r) => r.data),
  verifyLocation: (payload) => api.patch('/kitchens/me/location', payload).then((r) => r.data),
  updatePushToken: (expoPushToken) =>
    api.patch('/kitchens/me/push-token', { expoPushToken }).then((r) => r.data),
  getNearby: (radiusMeters = 3000) =>
    api.get('/kitchens/nearby', { params: { radiusMeters } }).then((r) => r.data),
};

export const catalogApi = {
  list: (params = {}) => api.get('/catalog', { params }).then((r) => r.data),
  getById: (commodityId, radiusMeters = 3000) =>
    api.get(`/catalog/${commodityId}`, { params: { radiusMeters } }).then((r) => r.data),
};

export const poolApi = {
  getNearby: (params = {}) => api.get('/pools/nearby', { params }).then((r) => r.data),
  getById: (poolId) => api.get(`/pools/${poolId}`).then((r) => r.data),
  getMyOrders: (status) =>
    api
      .get('/pools/my-orders', { params: status && status !== 'ALL' ? { status } : {} })
      .then((r) => r.data),
  getInvoice: (poolId) => api.get(`/pools/${poolId}/invoice`).then((r) => r.data),
  seedPool: (payload, idempotencyKey) =>
    api
      .post('/pools/seed', payload, {
        headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {},
      })
      .then((r) => r.data),
  joinPool: (poolId, quantityWeight, idempotencyKey) =>
    api
      .post(
        `/pools/${poolId}/join`,
        { quantityWeight },
        {
          headers: { 'x-idempotency-key': idempotencyKey },
        }
      )
      .then((r) => r.data),
};

export const deliveryApi = {
  getPending: () => api.get('/delivery/pending').then((r) => r.data),
  verifyHandoff: ({ qrCode, receivedWeight }) =>
    api
      .post('/delivery/verify', {
        qrCode,
        ...(receivedWeight !== undefined && receivedWeight !== ''
          ? { receivedWeight: Number(receivedWeight) }
          : {}),
      })
      .then((r) => r.data),
};

export const analyticsApi = {
  getMySavings: (months = 6) =>
    api.get('/analytics/me', { params: { months } }).then((r) => r.data),
};

export default api;
