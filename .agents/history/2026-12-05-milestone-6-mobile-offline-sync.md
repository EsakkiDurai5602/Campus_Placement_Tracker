# Milestone 6 — React Native Expo Android App & Offline Sync (2026-12-05)

## Summary
Built the React Native Expo mobile app in `/frontend-mobile` using the same Cognito Email OTP identity as web, `expo-secure-store` token storage, `expo-sqlite` account-partitioned offline cache, deterministic outbox queue with exponential backoff + jitter, conflict/rejection handling, EAS APK build configuration, and unit tests.

## Key Files Added
- Config & EAS: `frontend-mobile/package.json`, `app.json`, `eas.json` (`android.buildType: "apk"`), `tsconfig.json`, `vitest.config.ts`, `eslint.config.mjs`, `.env.example`
- Auth & Services: `src/auth/session.ts` (`expo-secure-store`), `src/auth/MobileAuthContext.tsx`, `src/services/apiClient.ts`, `src/services/wsClient.ts`
- SQLite & Offline Sync: `src/database/schema.ts`, `src/database/offlineStore.ts`, `src/database/expoSqliteAdapter.ts`, `src/sync/syncEngine.ts`
- Screens & UI: `app/_layout.tsx`, `app/index.tsx`, `app/(auth)/login.tsx`, `app/(auth)/signup.tsx`, `app/(tabs)/_layout.tsx`, `drives.tsx`, `applications.tsx`, `sync.tsx`, `app/drive/[driveId].tsx`, `src/components/OfflineBanner.tsx`
- Tests & Docs: `frontend-mobile/tests/offlineSync.test.ts`, `docs/DEPLOYMENT_MOBILE_APK.md`, `docs/ACCEPTANCE_MATRIX.md`

## Viva Preparation Q&A
1. **Why use `expo-secure-store` instead of `AsyncStorage` for Cognito tokens?**
   `AsyncStorage` is unencrypted plain storage on Android; `expo-secure-store` encrypts tokens using Android Keystore.
2. **How does the app avoid silent overwrites or duplicate submissions when syncing offline actions?**
   Each queued command gets a client-generated UUID `idempotencyKey` and stays `PENDING_SYNC` locally until confirmed. `409` responses transition the item to `CONFLICT` with the server error message instead of overwriting, while `400`/`403` transition to terminal `REJECTED`.
3. **How do you prevent User A's offline queue from syncing under User B's identity?**
   Every SQLite cache and outbox row is keyed/filtered by `actor_user_id`, `syncOutboxForUser` verifies `cmd.actorUserId === options.actorUserId`, and `logout()` clears both SecureStore and `store.clearUserPartition(actorId)`.
