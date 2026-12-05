# PlaceTrack API Specification (`/api/v1`)

Base URL: `<API_BASE_URL>/api/v1` (Amazon API Gateway HTTP API)

## Standard Response Envelope
- **Success**: `{ "success": true, "data": ..., "meta": { "requestId": "...", "nextCursor": "..." } }`
- **Error**: `{ "success": false, "error": { "code": "...", "message": "...", "requestId": "...", "details": [...] } }`

---

## Implemented Routes (Milestone 2)

### 0. Health
- **`GET /api/v1/health`** — Public (`Auth: NONE`). Returns `200` with `{ status: "ok", service: "placetrack-api", env, timestamp }`.

### 1. Auth (`AuthFunction`)
- **`POST /api/v1/auth/signup`** — Public. Strict body: `{ email, fullName, department?, graduationYear?, cgpa? }`. Rejects any `role` field (`400`). Registers passwordless Cognito user + creates DynamoDB `USER#<sub >` item with `role: "STUDENT"` and immutable audit event (`201`).
- **`POST /api/v1/auth/confirm-otp`** — Public. Body: `{ email, otp }`. Confirms Cognito signup email OTP (`200`). Returns `401` on invalid/expired OTP.
- **`POST /api/v1/auth/resend-otp`** — Public. Body: `{ email }`. Resends signup verification OTP (`200`). Maps throttling to `429`.
- **`POST /api/v1/auth/login/start`** — Public. Body: `{ email }`. Initiates Cognito `USER_AUTH` with `PREFERRED_CHALLENGE: EMAIL_OTP`, returning `{ challengeName, session }` (`200`).
- **`POST /api/v1/auth/login/verify`** — Public. Body: `{ email, session, otp }`. Completes `EMAIL_OTP` challenge and returns `{ accessToken, idToken, refreshToken?, expiresIn }` (`200`).
- **`POST /api/v1/auth/refresh`** — Public. Body: `{ refreshToken }`. Refreshes Cognito tokens (`200`).
- **`GET /api/v1/auth/me`** — Authenticated (`STUDENT | RECRUITER | TPO`). Verifies Cognito JWT + loads authoritative DynamoDB profile (`200`). Returns `401` if unauthenticated, `403` if `DISABLED`.

### 2. Users, RBAC & Audit (`UsersFunction`)
- **`GET /api/v1/users/me`** — Authenticated. Returns caller's profile (`200`).
- **`PATCH /api/v1/users/me`** — Authenticated. Strict body: `{ fullName?, department?, graduationYear?, cgpa?, companyName? }`. Rejects `role` tampering (`400`). Records `USER_PROFILE_UPDATED` audit event (`200`).
- **`POST /api/v1/users/provision`** — **`TPO` only** (`user:provision`). Body: `{ email, fullName, role: "TPO" | "RECRUITER", companyName? }`. Creates Cognito staff user, assigns Cognito group, creates DynamoDB profile + `USER_PROVISIONED` audit event (`201`). Returns `403` for `STUDENT` or `RECRUITER`.
- **`GET /api/v1/audit`** — **`TPO` only** (`audit:read`). Query: `?limit=25&cursor=<opaque>`. Queries `GSI3` (`AUDIT#ALL`) descending (`200`). Returns `403` for `STUDENT` or `RECRUITER`.

---

## Planned Route Families (Milestones 3–6)
- **Drives**: `GET /drives`, `POST /drives`, `GET /drives/{driveId}`, `PATCH /drives/{driveId}`, `POST /drives/{driveId}/publish`, `POST /drives/{driveId}/close`
- **Applications**: `GET /drives/{driveId}/applications`, `POST /drives/{driveId}/applications`, `GET /users/me/applications`, `GET /applications/{applicationId}`, `PATCH /applications/{applicationId}/status`
- **Interviews & Offers**: `GET /applications/{applicationId}/rounds`, `POST /applications/{applicationId}/rounds`, `PATCH /applications/{applicationId}/rounds/{roundId}`, `POST /applications/{applicationId}/offer`, `GET /applications/{applicationId}/offer`
- **Documents**: `POST /documents/upload` (Lambda-compatible Multer 5 MB path), `POST /documents/upload-url`, `POST /documents/{documentId}/complete`, `POST /documents/{documentId}/download-url`
- **Notifications**: `GET /notifications`, `PATCH /notifications/{notificationId}/read`
- **Dashboard**: `GET /dashboard/summary`, `GET /dashboard/daily`
- **Payments (Test Mode Only)**: `POST /payments/orders`, `POST /payments/verify`, `POST /payments/refunds`, `POST /payments/webhook`
