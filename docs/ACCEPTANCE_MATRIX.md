# PlaceTrack Acceptance Matrix

| Requirement | Implementation Location | API Route | AWS Resource | Web Screen | Mobile Screen | Automated Test | Manual Test | Evidence Link | Status | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Problem A selected & documented | `README.md`, `instructions.md` | N/A | N/A | N/A | N/A | N/A | Inspect docs | `README.md` | VERIFIED | Team |
| Monorepo & SAM JSON skeleton | `infra/sam_template_prod.json` | N/A | CloudFormation/SAM | N/A | N/A | `sam validate --lint`, `sam build` | Run SAM validate/build | `infra/sam_template_prod.json` | VERIFIED | Team |
| Cognito Email OTP signup/login | `backend/src/handlers/auth.ts`, `backend/src/services/cognitoAuthService.ts` | `/api/v1/auth/*` | Cognito User Pool (`ESSENTIALS`) + SES | Pending (Milestone 4) | Pending (Milestone 5) | `backend/tests/cognitoAuthService.test.ts`, `authServiceAndHandler.test.ts` | Postman Auth folder (after deploy) | `backend/src/handlers/auth.ts` | IN PROGRESS | Team |
| Server-side RBAC (TPO/Student/Recruiter) | `backend/src/auth/rbac.ts`, `jwtVerifier.ts`, `authMiddleware.ts` | All `/api/v1/*` | Lambda + API GW JWT Authorizer | Pending | Pending | `backend/tests/rbac.test.ts`, `jwtVerifier.test.ts`, `authServiceAndHandler.test.ts` | Student 403 check on `/users/provision` & `/audit` | `backend/src/auth/rbac.ts` | IN PROGRESS | Team |
| Placement Drive CRUD + pagination/filter (1,000+ records) | TBD | `/api/v1/drives*` | DynamoDB + GSI1 | TBD | TBD | TBD | TBD | TBD | NOT STARTED | Team |
| Student single-apply + state machine | TBD | `/api/v1/drives/{id}/applications` | DynamoDB TransactWrite | TBD | TBD | TBD | TBD | TBD | NOT STARTED | Team |
| Recruiter shortlist/reject & interviews | TBD | `/api/v1/applications/*` | DynamoDB + Lambda | TBD | TBD | TBD | TBD | TBD | NOT STARTED | Team |
| Private S3 upload (Multer 5 MB + pre-signed download) | TBD | `/api/v1/documents/*` | Private S3 + Lambda | TBD | TBD | TBD | TBD | TBD | NOT STARTED | Team |
| Real-time status updates (no manual refresh) | TBD | WebSocket API | API GW WebSocket + DDB | TBD | TBD | TBD | TBD | TBD | NOT STARTED | Team |
| In-app & email notifications | TBD | `/api/v1/notifications*` | DynamoDB + SES | TBD | TBD | TBD | TBD | TBD | NOT STARTED | Team |
| Immutable DynamoDB audit log | `backend/src/repositories/auditRepository.ts`, `backend/src/handlers/users.ts` | `GET /api/v1/audit` | DynamoDB + GSI3 | Pending | N/A | `backend/tests/userRepository.test.ts`, `authServiceAndHandler.test.ts` | TPO `/audit` query | `backend/src/repositories/auditRepository.ts` | IN PROGRESS | Team |
| Dashboard daily & status charts | TBD | `/api/v1/dashboard/*` | DynamoDB counters | TBD | TBD | TBD | TBD | TBD | NOT STARTED | Team |
| Razorpay test-mode payment/refund | TBD | `/api/v1/payments/*` | Secrets Manager + DDB | TBD | TBD | TBD | TBD | TBD | NOT STARTED | Team |
| Mobile SQLite offline view + queued sync | TBD | N/A (syncs via `/api/v1/*`) | N/A | N/A | TBD | TBD | TBD | TBD | NOT STARTED | Team |
| Rate limiting, validation, XSS/NoSQL injection tests | `backend/src/validation/`, `infra/sam_template_prod.json` | All `/api/v1/*` | API GW Throttling + Lambda Zod | Pending | Pending | `backend/tests/shared.test.ts`, `authServiceAndHandler.test.ts` | Invalid payload & role tampering | `backend/src/validation/authSchemas.ts` | IN PROGRESS | Team |
| Postman collection JSON | `tests/postman/` | All `/api/v1/*` | N/A | N/A | N/A | JSON parse | Postman run | `tests/postman/PlaceTrack.postman_collection.json` | IN PROGRESS | Team |
| Backend coverage >= 70% (target 100%) | `backend/` | N/A | N/A | N/A | N/A | `npm run test:coverage` (`91.96%` in Milestone 2) | Review coverage summary | `backend/vitest.config.ts` | IN PROGRESS | Team |
| AWS SAM deploy + Amplify Hosting + EAS APK + 3-min demo | `docs/` | All | SAM + Amplify + EAS | TBD | TBD | TBD | TBD | TBD | NOT STARTED | Team |
