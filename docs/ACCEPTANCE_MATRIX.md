# PlaceTrack Acceptance Matrix

| Requirement | Implementation Location | API Route | AWS Resource | Web Screen | Mobile Screen | Automated Test | Manual Test | Evidence Link | Status | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Problem A selected & documented | `README.md`, `instructions.md` | N/A | N/A | N/A | N/A | N/A | Inspect docs | `README.md` | IN PROGRESS | Team |
| Monorepo & SAM JSON skeleton | `infra/sam_template_prod.json` | N/A | CloudFormation/SAM | N/A | N/A | `sam validate` | Run `sam validate` | `infra/sam_template_prod.json` | IN PROGRESS | Team |
| Cognito Email OTP signup/login | TBD | `/api/v1/auth/*` | Cognito User Pool + SES | `/login`, `/signup` | Auth screens | TBD | TBD | TBD | NOT STARTED | Team |
| Server-side RBAC (TPO/Student/Recruiter) | TBD | All `/api/v1/*` | Lambda + API GW | Route guards (UX) | Role tabs (UX) | TBD | TBD | TBD | NOT STARTED | Team |
| Placement Drive CRUD + pagination/filter (1,000+ records) | TBD | `/api/v1/drives*` | DynamoDB + GSI1 | `/drives`, `/tpo/drives` | Drives tab | TBD | TBD | TBD | NOT STARTED | Team |
| Student single-apply + state machine | TBD | `/api/v1/drives/{id}/applications` | DynamoDB TransactWrite | `/drives/[id]` | Drive detail | TBD | TBD | TBD | NOT STARTED | Team |
| Recruiter shortlist/reject & interviews | TBD | `/api/v1/applications/*` | DynamoDB + Lambda | `/recruiter/*` | Recruiter tab | TBD | TBD | TBD | NOT STARTED | Team |
| Private S3 upload (Multer 5 MB + pre-signed download) | TBD | `/api/v1/documents/*` | Private S3 + Lambda | Document uploader | Document viewer | TBD | TBD | TBD | NOT STARTED | Team |
| Real-time status updates (no manual refresh) | TBD | WebSocket API | API GW WebSocket + DDB | Live status listener | Live status listener | TBD | TBD | TBD | NOT STARTED | Team |
| In-app & email notifications | TBD | `/api/v1/notifications*` | DynamoDB + SES | Notification center | Notifications screen | TBD | TBD | TBD | NOT STARTED | Team |
| Immutable DynamoDB audit log | TBD | `/api/v1/audit` | DynamoDB | `/tpo/audit` | N/A | TBD | TBD | TBD | NOT STARTED | Team |
| Dashboard daily & status charts | TBD | `/api/v1/dashboard/*` | DynamoDB counters | `/tpo/dashboard` | Summary screen | TBD | TBD | TBD | NOT STARTED | Team |
| Razorpay test-mode payment/refund | TBD | `/api/v1/payments/*` | Secrets Manager + DDB | Payment test modal | Payment test screen | TBD | TBD | TBD | NOT STARTED | Team |
| Mobile SQLite offline view + queued sync | TBD | N/A (syncs via `/api/v1/*`) | N/A | N/A | Offline queue UI | TBD | TBD | TBD | NOT STARTED | Team |
| Rate limiting, validation, XSS/NoSQL injection tests | TBD | All `/api/v1/*` | API GW + Lambda Zod | Form validation | Form validation | TBD | TBD | TBD | NOT STARTED | Team |
| Postman collection JSON | `tests/postman/` | All `/api/v1/*` | N/A | N/A | N/A | JSON parse / Newman | Postman run | `tests/postman/PlaceTrack.postman_collection.json` | IN PROGRESS | Team |
| Backend coverage >= 70% (target 100%) | `backend/` | N/A | N/A | N/A | N/A | Vitest/Jest coverage | Review report | TBD | NOT STARTED | Team |
| AWS SAM deploy + Amplify Hosting + EAS APK + 3-min demo | `docs/` | All | SAM + Amplify + EAS | Hosted URL | APK install | Lighthouse / E2E | Physical device + demo | TBD | NOT STARTED | Team |
