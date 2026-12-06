# PlaceTrack API Specification (`/api/v1`)

Base URL: `<API_BASE_URL>/api/v1` (Amazon API Gateway HTTP API)  
WebSocket URL: `<WS_BASE_URL>` (Amazon API Gateway WebSocket API)

## Standard Response Envelope
- **Success**: `{ "success": true, "data": ..., "meta": { "requestId": "...", "nextCursor": "..." } }`
- **Error**: `{ "success": false, "error": { "code": "...", "message": "...", "requestId": "...", "details": [...] } }`

---

## Implemented Routes

### 0. Health & WebSocket
- **`GET /api/v1/health`** — Public (`Auth: NONE`). Returns `200`.
- **`WSS $connect / $disconnect / $default`** — Authenticates via Cognito JWT (`Sec-WebSocket-Protocol: bearer.<jwt>` or `?token=`). Stores user-scoped connection in DynamoDB; pushes status updates only to authorized users and removes stale connections on `GoneException`.

### 1. Auth (`AuthFunction`)
- **`POST /api/v1/auth/signup`** — Public. Strictly forces `role: "STUDENT"` (`400` if `role` injected).
- **`POST /api/v1/auth/confirm-otp`**, **`/auth/resend-otp`**, **`/auth/login/start`**, **`/auth/login/verify`**, **`/auth/refresh`**, **`GET /api/v1/auth/me`**.

### 2. Users, RBAC & Audit (`UsersFunction`)
- **`GET /api/v1/users/me`**, **`PATCH /api/v1/users/me`** (rejects `role` tampering with `400`).
- **`GET /api/v1/users`** — `TPO` only (`GSI2`, `?role=STUDENT|RECRUITER|TPO&search=&limit=&cursor=`). Monitor registered users & CGPA/dept profiles.
- **`PATCH /api/v1/users/{userId}/status`** — `TPO` only (`403` others, `409` on self-block). Toggles account `ACTIVE` / `DISABLED` (blocked) with audit event.
- **`POST /api/v1/users/provision`** — `TPO` only (`403` for `STUDENT`/`RECRUITER`).
- **`GET /api/v1/audit`** — `TPO` only (`GSI3`, descending cursor pagination).

### 3. Placement Drives (`DrivesFunction`)
- **`GET /api/v1/drives`** — Authenticated.
  - `STUDENT`: queries `GSI1` (`DRIVES#PUBLISHED`) with optional `?companyPrefix=&department=&limit=&cursor=`.
  - `RECRUITER`: queries `GSI2` (`RECRUITER#<recruiterId>`) returning only assigned drives.
  - `TPO`: queries `GSI1` by `?status=DRAFT|PUBLISHED|PAUSED|CLOSED|ARCHIVED`.
- **`POST /api/v1/drives`** — `TPO` only (`201`). Creates `DRAFT` drive + recruiter assignment records + audit event + dashboard daily/summary increments.
- **`GET /api/v1/drives/{driveId}`** — Authenticated. Students cannot read `DRAFT` (`404`); Recruiters blocked from unassigned drives (`403`).
- **`PATCH /api/v1/drives/{driveId}`** — `TPO` only (`200`).
- **`POST /api/v1/drives/{driveId}/publish`** & **`/close`** — `TPO` only (`200`), enforced by `assertDriveTransition`.
- **`DELETE /api/v1/drives/{driveId}`** — `TPO` only (`200`). Archives/removes drive and decrements published counter if active.

### 4. Applications, Interviews & Offers (`ApplicationsFunction`)
- **`POST /api/v1/drives/{driveId}/applications`** — `STUDENT` only (`201`). Validates `PUBLISHED` status, `openAt`..`closeAt` window, `minCgpa`, and `allowedDepartments`. Uses `TransactWriteCommand` with lock `LOCK#DRIVE#<driveId>#STUDENT#<studentId>` (`409` on duplicate). Emits audit event, notification/SES email, dashboard increment, and WebSocket event.
- **`GET /api/v1/users/me/applications`** — Student's own applications (`USER#<studentId>`, cursor paginated).
- **`GET /api/v1/drives/{driveId}/applications`** — `TPO` or assigned `RECRUITER` only (`403` otherwise).
- **`GET /api/v1/applications/{applicationId}`** — Owning `STUDENT`, assigned `RECRUITER`, or `TPO` (`403` on IDOR).
- **`PATCH /api/v1/applications/{applicationId}/status`** — Enforces explicit state machine + role permissions (Student `WITHDRAWN` only before `SELECTED`; Recruiter/TPO review transitions). Pushes WebSocket update + in-app/SES notification + audit event.
- **`GET / POST /api/v1/applications/{applicationId}/rounds`**, **`PATCH /api/v1/applications/{applicationId}/rounds/{roundId}`** — Assigned `RECRUITER`/`TPO` schedule & score rounds; Students view own rounds.
- **`POST / GET /api/v1/applications/{applicationId}/offer`** — Assigned `RECRUITER`/`TPO` issues offer (transitions `SELECTED -> OFFERED`); owning Student views offer.

### 5. Notifications (`NotificationsFunction`)
- **`GET /api/v1/notifications`** — Paginated user notifications (`USER#<userId>`).
- **`PATCH /api/v1/notifications/{notificationId}/read`** — Marks notification read (`200`).

### 6. Dashboard (`DashboardFunction`)
- **`GET /api/v1/dashboard/summary`** — `TPO` only (`403` for others). Reads materialized `STATS#SUMMARY` counters (no table scan).
- **`GET /api/v1/dashboard/daily?from=YYYY-MM-DD&to=YYYY-MM-DD`** — `TPO` only. Queries `STATS#DAILY` range.

---

## Implemented Routes (Milestone 4 Additions)

### 7. Private S3 Documents (`DocumentsFunction`)
- **`POST /api/v1/documents/upload`** — Authenticated (`document:upload`). Lambda-compatible **Multer** (`memoryStorage`, max 5 MB, 1 file) route. Validates extension, MIME type, and leading magic bytes (`%PDF-`, JPEG, PNG), uploads to private S3 (`AES256`), records S3 key + SHA-256 in DynamoDB + audit event (`201`).
- **`POST /api/v1/documents/upload-url`** — Authenticated (`document:upload`). Issues 60-second pre-signed S3 `PUT` URL (`201`).
- **`POST /api/v1/documents/{documentId}/complete`** — Owner or `TPO`. Runs S3 `HeadObject` to verify actual object size and content type (`200`).
- **`POST /api/v1/documents/{documentId}/download-url`** — Owner, `TPO`, or assigned `RECRUITER` (via related application's drive). Returns 60-second pre-signed S3 `GET` URL (`200`).

### 8. Razorpay Test-Mode Payments (`PaymentsFunction`)
- **`POST /api/v1/payments/orders`** — Authenticated (`payment:manage`). Creates a Razorpay **test-mode** order (`rzp_test_*` enforced) via Secrets Manager credentials with optional `Idempotency-Key` (`201`). Never returns `keySecret`.
- **`POST /api/v1/payments/verify`** — Verifies `HMAC-SHA256(orderId + "|" + paymentId, keySecret)` using `timingSafeEqual` and checks amount/currency match (`200` `PAID`, or `401` `FAILED` on invalid signature).
- **`POST /api/v1/payments/refunds`** — Initiates Razorpay test-mode refund on a `PAID` order (`200` `REFUNDED` / `REFUND_PENDING`).
- **`POST /api/v1/payments/webhook`** — Public webhook verified strictly via raw-body `X-Razorpay-Signature` HMAC (`401` on tamper) and atomic event-ID idempotency claim (`200`).
