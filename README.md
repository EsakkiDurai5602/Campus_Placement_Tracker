# PlaceTrack — Campus Placement Tracker SaaS (Problem A)

PlaceTrack is a serverless Campus Placement Tracker SaaS built for **Cybernetics Software Pvt. Ltd. — Junior Software Developer Assessment (Problem A)**.

It supports three independently authenticated and server-enforced roles:
- **TPO (Training & Placement Officer)**: Creates, updates, publishes, and closes placement drives; assigns recruiters; provisions `TPO`/`RECRUITER` accounts; monitors daily & status analytics; inspects immutable DynamoDB audit trails.
- **Student**: Registers & signs in via Cognito password or Email OTP, browses/searches/filters published drives, uploads private documents (PDF/JPG/PNG ≤ 5 MB), applies once per drive, chats with assigned recruiters, tracks live status changes & interview rounds, views offers, and works offline on Android with SQLite + automatic outbox sync.
- **Recruiter**: Accesses only assigned drives and applicants, chats with applicants, shortlists/rejects candidates, schedules/scores interview rounds, and issues offers.

---

## Feature Implementation Matrix (Honest Status)

| Feature | Code & Unit Tests | Live AWS / Device Verification |
| :--- | :--- | :--- |
| Cognito Password Login & Email OTP Signup/Login | **Implemented** (`backend`, `frontend-web`, `frontend-mobile`; staged OTP-first password reset on web and mobile) | **Rebuild required**; password auth and SES reset flow enabled in SAM template |
| Applicant ↔ Assigned Recruiter Chat | **Implemented** (REST endpoints, WebSocket refresh, web/mobile screens, RBAC tests) | **Rebuild required**; not deployed to AWS by this change |
| Demo Seed Accounts, Drives, Applications & Starter Chats | **Implemented** (`npm run seed:demo`; 10 students, 4 recruiters, existing TPO preserved) | **Run seed after AWS deploy**; see [AWS deployment guide](docs/DEPLOYMENT_AWS.md) |
| Server-side RBAC & State Machines (`TPO`/`STUDENT`/`RECRUITER`) | **Implemented** (`rbac.ts`, `stateMachine.ts`) | **Deployed** (`placetrack-dev` Lambdas + HTTP API; Postman E2E pending staff tokens) |
| Drive CRUD, Prefix Search, Filters & Cursor Pagination | **Implemented** (`drives.ts`, `driveRepository.ts`) | **Verified live** (`placetrack-dev-data` seeded with `3,026` items: 50 drives, 100 students, 950 apps) |
| Atomic Single-Apply, Rounds & Offers | **Implemented** (`applications.ts`, `TransactWriteCommand`) | **Deployed** (`placetrack-dev` live; E2E walkthrough pending) |
| Real-Time Status Updates Without Manual Refresh | **Implemented** (API Gateway WebSocket + WS clients) | **Deployed** (`wss://1gam9n8qn7.execute-api.ap-southeast-2.amazonaws.com/dev` live) |
| In-App + Decoupled SES Email Notifications | **Implemented** (`notifications.ts`, `notificationService.ts`) | **Deployed** (SES `saktivel6786@gmail.com` `SUCCESS` in `ap-southeast-2` sandbox) |
| Private S3 Upload (Multer 5 MB + Pre-Signed URLs) | **Implemented** (`documents.ts`, `fileValidation.ts`) | **Deployed** (`placetrack-dev-documents-347347684472`, `BlockPublicAccess` all `true`) |
| Razorpay Test-Mode Subscriptions, Verify, History, Webhook & Refund | **Implemented** (`payments.ts`, `paymentService.ts`, `RazorpayTestPanel.tsx`, `/student/payments`) | **Deployed** (`placetrack-dev` Secrets Manager `rzp_test_*`) |
| Immutable Audit Log & Dashboard Daily/Status Charts | **Implemented** (`auditRepository.ts`, `dashboard.ts`, Recharts) | **Deployed** (`placetrack-dev` live with seeded counters) |
| Mobile SQLite Offline Cache + Deterministic Outbox Sync | **Implemented** (`offlineStore.ts`, `syncEngine.ts`) | **APK Built & Verified** (`95.72 MB`, SHA-256 verified; physical device airplane-mode test ready) |

---

## Architecture & AWS Boundaries (No EC2)
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full diagram and breakdown:
- **Web**: Next.js App Router `15.5.x` (TypeScript strict, Tailwind, TanStack Query, Recharts) -> AWS Amplify Hosting ([amplify.yml](amplify.yml)).
- **Mobile**: React Native Expo (Expo Router, `expo-secure-store`, `expo-sqlite`, `NetInfo`) -> EAS Android `.apk` ([frontend-mobile/eas.json](frontend-mobile/eas.json)).
- **Backend**: 10 modular AWS Lambda functions (Node.js 22 ARM64, TypeScript strict) behind Amazon API Gateway HTTP API (`/api/v1`) and WebSocket API.
- **Database & Storage**: Single-table Amazon DynamoDB (`PK`, `SK`, `GSI1`–`GSI3`, TTL, PITR) + Private Amazon S3 (`BlockPublicAccess` ON, `AES256`).
- **IaC**: Valid CloudFormation/SAM JSON strictly at [infra/sam_template_prod.json](infra/sam_template_prod.json).

---

## Local Setup (< 10 Minutes)

### Prerequisites
- Node.js 22 LTS (`node --version`), npm 11+, Git, AWS CLI v2, AWS SAM CLI (`sam --version`), EAS CLI (`eas --version` for APK builds).

### 1. Clone & Install
```powershell
git clone https://github.com/EsakkiDurai5602/Campus_Placement_Tracker.git
cd Campus_Placement_Tracker

cd backend; npm ci; cd ..
cd frontend-web; npm ci; cd ..
cd frontend-mobile; npm ci; cd ..
```

### 2. Configure Public Environment Templates (Zero Secrets in `.env`)
Copy `.env.example` into `.env.local` for `frontend-web` and `.env` for `frontend-mobile` only if pointing to a deployed `placetrack-dev` stack.

### 3. Run All Checks Locally
```powershell
# Backend (TypeScript, ESLint, Vitest)
cd backend; npm run build; npm run lint; npm run test:coverage; cd ..

# Web (TypeScript, ESLint, 6 Vitest tests across 3 files, Production Next.js build)
cd frontend-web; npm run typecheck; npm run lint; npm test; npm run build; cd ..

# Mobile (TypeScript, ESLint, 2 SQLite offline-sync Vitest tests)
cd frontend-mobile; npm run typecheck; npm run lint; npm test; cd ..

# AWS SAM validation & build
npm run sam:validate:lint
sam build --template-file infra/sam_template_prod.json --cached
```

---

## Environment Variable Classification

| Variable | Visibility | Where Stored |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_API_BASE_URL` / `EXPO_PUBLIC_API_BASE_URL` | **Public** | Amplify / EAS env vars |
| `NEXT_PUBLIC_WS_BASE_URL` / `EXPO_PUBLIC_WS_BASE_URL` | **Public** | Amplify / EAS env vars |
| `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, `AWS_REGION` | **Public** | Amplify / EAS env vars |
| `CURSOR_SIGNING_SALT` | **Secret** | CloudFormation `NoEcho` parameter (also protects password-reset challenge digests) |
| `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | **Secret** | AWS Secrets Manager (`PaymentSecretArn`) |
| AWS IAM Deployment Credentials | **Secret** | Local `~/.aws/credentials` or IAM Identity Center (NEVER `.env` or Git) |

---

## Postman Collection & Automated API Testing
- Collection: [tests/postman/PlaceTrack.postman_collection.json](tests/postman/PlaceTrack.postman_collection.json)
- Environment Template: [tests/postman/PlaceTrack.postman_environment.json.example](tests/postman/PlaceTrack.postman_environment.json.example)

**How to use**:
1. Open Postman -> **Import** both JSON files.
2. Duplicate the environment example (do not commit filled tokens) and set `baseUrl` (`https://698znehgx0.execute-api.ap-southeast-2.amazonaws.com/api/v1`) and `cognitoClientId` (`1mhepps4j6e43iane276bcq5cs`).
3. Run `01 - Auth` (`Student Signup` -> `Confirm OTP` -> `Start Login` -> `Verify Login`), which auto-populates `studentToken`. Set `tpoToken` and `recruiterToken` from provisioned staff logins.
4. Run the full collection (includes negative `400` role escalation, `401` missing token, `403` Student-to-TPO/Audit blocks, `409` duplicate apply, Multer upload, and `401` invalid Razorpay signature tests).

---

## Deployment Links & Artifacts (Verified Live)
- **GitHub Repository**: https://github.com/EsakkiDurai5602/Campus_Placement_Tracker
- **AWS Region & Stack**: `ap-southeast-2` (Sydney — AWS account SCP `RegionFloor` region), CloudFormation/SAM stack `placetrack-dev`
- **Live HTTP API Base URL**: https://698znehgx0.execute-api.ap-southeast-2.amazonaws.com/api/v1 (`GET /api/v1/health` -> `200 OK`)
- **Live WebSocket URL**: `wss://1gam9n8qn7.execute-api.ap-southeast-2.amazonaws.com/dev`
- **Cognito Pool & Client**: `ap-southeast-2_E72UybJdX` / `1mhepps4j6e43iane276bcq5cs`
- **DynamoDB Table & Private S3 Bucket**: `placetrack-dev-data` (`3,026` seeded items) / `placetrack-dev-documents-347347684472` (`BlockPublicAccess` all `true`)
- **Hosted Web URL (AWS Amplify)**: https://campus-placement-tracker.amplify.app/
- **Android APK Download Folder (Google Drive)**: https://drive.google.com/drive/folders/1bnz9jutG1MR1g4d06KaS_L5u5yemsFEe?usp=sharing
- **Expo EAS Build & Direct APK Artifact**: [EAS Build `fccba8ed`](https://expo.dev/accounts/esakkidurai56/projects/placetrack/builds/fccba8ed-d1fc-441c-860a-49b0a0e6638a) | [`PlaceTrack.apk` (`95.72 MB`)](https://expo.dev/artifacts/eas/kLyxUodtO1DcQOD1k89EVgM9IcW2bwmNJeuE6O8b60s.apk)
- **Android APK SHA-256 Checksum**: `EE0D81B3BC04343B1496D486E094029920BF9AF03AAFBF581D47AF30B419606F`
- **AWS Deployment Guide (Console + SAM)**: [docs/DEPLOYMENT_AWS.md](docs/DEPLOYMENT_AWS.md)
- **Amplify Hosting Guide**: [docs/DEPLOYMENT_AMPLIFY.md](docs/DEPLOYMENT_AMPLIFY.md)
- **Expo Android APK Guide**: [docs/DEPLOYMENT_MOBILE_APK.md](docs/DEPLOYMENT_MOBILE_APK.md)
- **3-Minute Demo Script**: [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md)
- **3-Minute Public Demo Link**: *Pending screen recording (`docs/DEMO_SCRIPT.md`)*

---

## AWS Cost Estimate Summary (`ap-south-1`)
Estimated **\$0.20 – \$2.00 / month** on AWS Free Tier for assessment traffic (~100k requests/month, 1 GB DynamoDB, 5 GB S3, 2k SES emails). Full breakdown in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Security Controls & Known Limitations
- **Controls**: Cognito RS256 JWKS verification + DB `ACTIVE` check, centralized RBAC (`rbac.ts`), Zod `.strict()` schemas blocking unknown fields & NoSQL operator objects, magic-byte file verification (`%PDF-`, JPEG, PNG), private S3 with 60s pre-signed URLs, HMAC-signed pagination cursors, `httpOnly` `SameSite=Lax` web cookies + CSRF header, `expo-secure-store` on mobile, `timingSafeEqual` Razorpay HMAC verification, and redacted CloudWatch JSON logs.
- **Known Limitations**:
  1. DynamoDB filtering supports prefix (`begins_with`) and equality filters rather than full-text fuzzy search (OpenSearch omitted to keep cost near zero).
  2. In SES Sandbox mode, Cognito Email OTP and SES notification emails only deliver to verified email identities until SES Production Access is granted.
  3. `InMemoryRateLimiter` protects warm Lambda instances alongside API Gateway throttling; strict cross-instance quotas would require AWS WAF or DynamoDB atomic token buckets.

---

## One-More-Week Improvement Plan
1. Upgrade `zod` to v4 and `vitest` to latest stable across packages once breaking changes are reviewed (`npm audit` triage).
2. Add AWS WAFv2 rate-based rules on API Gateway and CloudWatch alarms on 5xx / DynamoDB throttling.
3. Add ClamAV / GuardDuty S3 Malware Protection scan before marking uploaded documents `READY`.
4. Expand Playwright E2E suite against live `placetrack-dev` with automated Lighthouse CI budget (`>85`).
5. Support offline interview-round feedback drafts for recruiters on mobile.
