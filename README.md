# CloudPool — Micro-Order Wholesale Aggregation Platform (PS #268)

Mobile-first wholesale supply chain platform for independent cloud kitchens. Aggregates fragmented daily ingredient orders within a 3 km geographic radius using PostGIS spatial indexing and atomic PostgreSQL row locks to unlock bulk mandi pricing.

## Tech Stack
- **Mobile:** React Native (Expo JS), `react-native-maps`, `expo-location`, `AsyncStorage`, periodic REST refresh
- **Backend:** Node.js, Express, Prisma ORM; Socket.IO and `node-cron` for local development
- **Database:** PostgreSQL with the PostGIS extension (Supabase supported)

## Project Structure
- `backend/` — REST API, local Socket.IO hub, spatial clustering & atomic pooling engine
- `mobile/` — Expo Android/iOS application for cloud kitchen owners

## Prerequisites
- Node.js 22 or 24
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

Configure the backend database and environment variables in `backend/.env` before starting the server. Copy `backend/.env.example`; for local development, `DATABASE_URL` and `DIRECT_URL` can use the same PostgreSQL connection.

## Free Prototype Deployment (Vercel Hobby + Supabase Free)

Vercel Hobby is restricted to personal or non-commercial use. Supabase Free projects may pause after a week with insufficient activity. This setup is for a non-commercial prototype; check the providers' current terms and limits before relying on it.

The mobile app refreshes pool and order data every 15 seconds while the relevant screen is focused and the app is in the foreground. This replaces Socket.IO for the free deployment. The pool finalizer still runs every minute: Supabase Cron calls a protected Vercel endpoint, rather than using Vercel Cron (which is limited to daily schedules on Hobby).

### Prepare Supabase

1. Create a Supabase project and inspect its database before applying schema changes. The commands below are for a new/empty database; do not run `prisma db push` against an existing database without first reviewing its schema and backing up its data.
2. In Supabase, enable PostGIS in the dedicated `extensions` schema (the Supabase default).
3. Configure `DATABASE_URL` with the Supabase **Transaction Pooler** URL (port `6543`, with `pgbouncer=true` and a low `connection_limit`, e.g. `1`). Configure `DIRECT_URL` with the Supabase direct/session connection URL for Prisma schema operations.
4. With those variables available to Prisma CLI, create the initial schema from `backend/`:

   ```bash
   npx prisma db push
   ```

5. Apply `backend/prisma/migrations/001_enable_postgis.sql` and `002_performance_indexes.sql` in the Supabase SQL Editor after the Prisma tables exist.

Use the pooler URL only for the application; use the direct/session URL for Prisma schema operations. Store passwords only in local ignored environment files or provider environment settings, never in source control.

### Deploy the API to Vercel

1. Import the repository into Vercel and set the project **Root Directory** to `backend/` and framework preset to **Express**. `backend/vercel.json` runs `prisma generate` during builds so the deployed function has a generated Prisma Client.
2. Set these environment variables for the Vercel deployment:
   - `DATABASE_URL` — Supabase Transaction Pooler URL.
   - `DIRECT_URL` — Supabase direct/session URL.
   - `JWT_SECRET` — a newly generated, strong secret.
   - `JWT_EXPIRES_IN` — for example, `7d`.
   - `CRON_SECRET` — a separate, newly generated secret used only by the finalizer endpoint.
3. Deploy and note the resulting base URL, such as `https://your-project.vercel.app`. For CLI deployments of this linked repository, run `vercel deploy --prod` from the repository root.
4. Set `EXPO_PUBLIC_API_URL` in the mobile build environment to `https://your-project.vercel.app/api`.

If a Supabase database password has ever been exposed, rotate it before deployment. Do not send secrets in chat or commit them.

### Schedule the pool finalizer

1. In Supabase, enable the `pg_cron`, `pg_net`, and Vault extensions.
2. In the Supabase Vault dashboard, add `cloudpool_vercel_base_url` with your Vercel base URL and `cloudpool_finalizer_secret` with the same value configured as Vercel's `CRON_SECRET`.
3. Run `backend/deploy/supabase-cron.sql` once in the Supabase SQL Editor. It schedules an authenticated request to `/api/cron/finalize-pools` every minute without putting secrets in SQL source.
4. Check Supabase Cron history and Vercel function logs to confirm successful requests. The endpoint returns an error if any pool fails to finalize.

Provider references: [Vercel Express](https://vercel.com/docs/frameworks/backend/express), [Vercel Hobby terms](https://vercel.com/legal/terms), [Vercel Cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing), [Supabase Prisma](https://supabase.com/docs/guides/database/prisma), and [Supabase Cron](https://supabase.com/docs/guides/cron).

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

For a mobile build that uses the deployed API, set `EXPO_PUBLIC_API_URL` to `https://kitchen-sync-app.vercel.app/api` in the build environment. A local `mobile/.env` can hold this value for local Expo runs; it is ignored by Git. Omit it or use a local backend URL when developing against a local server.

To build an installable Android APK with EAS, run this from `mobile/`:

```bash
npx eas-cli@latest build --platform android --profile preview
```

The `preview` profile in `mobile/eas.json` creates an internal-distribution APK and sets the deployed API URL. Download the completed build from the EAS build page or with `npx eas-cli@latest build:download --build-id <build-id>`.

For Android emulator development, forward the backend port after starting the emulator:

```bash
adb reverse tcp:5000 tcp:5000
```
