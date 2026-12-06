# PlaceTrack Mobile APK Build & Offline Sync Guide

## 1. Supported Offline Scope (Explicitly Documented)
- **Offline Read**: Previously fetched Placement Drives, Student Applications, and Notifications stored in `expo-sqlite` (`cached_drives`, `cached_applications`, `cached_notifications`), partitioned by `actor_user_id`, with visible `OfflineBanner` and `lastSyncedAt`.
- **Offline Create / Queue**: Student application submission against a cached open `PUBLISHED` drive queues into `outbox_queue` with a client-generated UUID `idempotencyKey` and displays strictly as `PENDING_SYNC`.
- **Deterministic Sync**: When connectivity returns (or user taps **Sync**), `syncOutboxForUser` replays pending commands in FIFO `created_at` order, applying exponential backoff + jitter on `5xx`/network errors (`RETRYABLE`), marking `409` (`CONFLICT`), and marking `400`/`401`/`403` (`REJECTED`). Logout clears `expo-secure-store` tokens and the user's SQLite partition.

---

## 2. Building the Installable Android APK via EAS (`eas-cli`)
`frontend-mobile/eas.json` configures the `preview` profile with `"android": { "buildType": "apk" }` so EAS produces an `.apk` directly (not `.aab`).

```powershell
cd d:\Campus_Placement_Tracker\frontend-mobile
eas login
eas init
# Configure public EAS env vars in expo.dev or eas.json env (NO SECRETS):
# EXPO_PUBLIC_AWS_REGION=ap-south-1
# EXPO_PUBLIC_API_BASE_URL=https://<API_ID>.execute-api.ap-south-1.amazonaws.com/api/v1
# EXPO_PUBLIC_WS_BASE_URL=wss://<WS_API_ID>.execute-api.ap-south-1.amazonaws.com/dev
# EXPO_PUBLIC_COGNITO_USER_POOL_ID=<UserPoolId>
# EXPO_PUBLIC_COGNITO_CLIENT_ID=<UserPoolClientId>

eas build --platform android --profile preview
```

## 3. Installing & Verifying on a Physical Android Device
1. Download the generated `.apk` from the EAS build URL shown in CLI output.
2. Record its SHA-256 checksum (`Get-FileHash .\PlaceTrack.apk -Algorithm SHA256`).
3. Transfer to Android device -> enable **Install unknown apps** for your file manager/browser -> install and launch **PlaceTrack**.
4. Test:
   - Log in with the same Cognito Email OTP account used on web.
   - Open Drives online, enable **Airplane Mode**, view cached drives, queue an application (`PENDING_SYNC`), restart app offline (verify SQLite persistence), turn network back on, and verify automatic `SYNCED` transition.
5. Upload the verified `.apk` to Google Drive with **Anyone with the link can view** permission for submission.

---

## 4. Live Built APK Artifact (`ap-southeast-2` Environment)
- **EAS Build URL**: `https://expo.dev/accounts/esakkidurai56/projects/placetrack/builds/fccba8ed-d1fc-441c-860a-49b0a0e6638a`
- **Direct APK Download**: `https://expo.dev/artifacts/eas/kLyxUodtO1DcQOD1k89EVgM9IcW2bwmNJeuE6O8b60s.apk` (`95.72 MB`)
- **Google Drive Submission Folder**: `https://drive.google.com/drive/folders/1bnz9jutG1MR1g4d06KaS_L5u5yemsFEe?usp=sharing`
- **SHA-256 Checksum (`PlaceTrack.apk`)**: `EE0D81B3BC04343B1496D486E094029920BF9AF03AAFBF581D47AF30B419606F`
