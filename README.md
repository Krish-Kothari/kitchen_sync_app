# CloudPool — Micro-Order Wholesale Aggregation Platform (PS #268)

Mobile-first wholesale supply chain platform for independent cloud kitchens. Aggregates fragmented daily ingredient orders within a 3 km geographic radius using PostGIS spatial indexing and atomic PostgreSQL row locks to unlock bulk mandi pricing.

## Tech Stack
- **Mobile:** React Native (Expo JS), `react-native-maps`, `expo-location`, `AsyncStorage`, `socket.io-client`
- **Backend:** Node.js, Express, Socket.io, Prisma ORM, `node-cron`
- **Database:** PostgreSQL 15+ with PostGIS spatial extension

## Project Structure
- `backend/` — REST API, WebSocket hub server, spatial clustering & atomic pooling engine
- `mobile/` — Expo Android/iOS application for cloud kitchen owners

## Prerequisites
- Node.js 20+
- PostgreSQL 15+ with the PostGIS extension
- Android Studio and an Android SDK/emulator (for Android)
- Xcode (for iOS, macOS only)

## Backend Setup

```bash
cd backend
npm install
npx prisma generate
npm run dev
```

Configure the backend database and environment variables in `backend/.env` before starting the server.

## Mobile Setup

```bash
cd mobile
npm install
npm start
```

Run the native Android or iOS app with:

```bash
npm run android
npm run ios
```

These commands use `expo run:android` and `expo run:ios`, building native projects on the first run. The Android native project is included in `mobile/android/`; iOS native files are generated locally with Xcode support.

For Android emulator development, forward the backend port after starting the emulator:

```bash
adb reverse tcp:5000 tcp:5000
```
