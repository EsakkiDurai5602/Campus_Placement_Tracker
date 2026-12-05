# PlaceTrack Mobile App — AI Agent Instructions (Expo React Native)

> **Canonical Rules**: Always read and obey `../../instructions.md` first.

## 1. Tech Stack
- **Framework**: React Native with Expo (TypeScript `strict: true`) + Expo Router.
- **Auth Storage**: `expo-secure-store` for Cognito tokens (NEVER store raw tokens in `AsyncStorage`).
- **Offline Persistence**: `expo-sqlite` for cached domain data and the durable outbox queue; `@react-native-community/netinfo` for advisory connectivity status.
- **Build Target**: Installable Android `.apk` via EAS Build (`eas.json` preview/assessment profile with `android.buildType: "apk"`).

## 2. Folder Architecture (`frontend-mobile/`)
- `app/` — Expo Router screens & role-aware navigation groups.
- `src/features/` — Domain screens/hooks (`auth`, `drives`, `applications`, `interviews`, `notifications`, `documents`, `payments`).
- `src/components/` — Reusable UI, offline status banner, sync queue indicator.
- `src/database/` — SQLite schema, migrations, and typed local DAO helpers.
- `src/sync/` — Outbox queue engine, backoff/jitter retry, deterministic sync & conflict state machine.
- `src/services/` — Single typed API client + WebSocket listener.
- `src/auth/` — Cognito Email OTP integration & SecureStore session manager.
- `src/config/` — Public runtime environment config.
- `src/types/` — Shared domain types & sync state enums.
- `tests/` — Unit tests for SQLite persistence, outbox queue, conflict resolution, and logout cleanup.

## 3. Offline-First & Sync Rules
- **Shared Identity**: Uses the exact same Cognito User Pool & App Client as web.
- **Explicit States**: Locally queued mutations must be marked `PENDING_SYNC` (never server-confirmed). Sync outcomes: `SYNCED`, `RETRYABLE`, `CONFLICT`, `REJECTED`.
- **Idempotency**: Every outbox item carries a client-generated UUID `idempotencyKey`, `actorUserId`, `entityId`, `createdAt`, and `schemaVersion`.
- **Account Isolation**: Partition cached rows by `actorUserId` and clear user-scoped SQLite cache + outbox safely on logout/account switch. Never sync User A's queued actions under User B's token.
- **Retries**: Exponential backoff + jitter for 5xx/network errors; stop retrying 4xx validation/auth/conflict errors and surface clear feedback.
