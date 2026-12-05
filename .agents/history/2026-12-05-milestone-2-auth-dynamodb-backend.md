# Milestone 2 — Backend TDD Foundation, Cognito Email OTP, RBAC & DynamoDB Single-Table (2026-12-05)

## Summary
Implemented the TypeScript strict backend scaffold using TDD, Cognito Email OTP service, RS256 JWT verifier, centralized RBAC permission matrix, DynamoDB single-table repositories (`UserRepository`, `AuditRepository`), Lambda handlers (`health`, `auth`, `users`), Postman collection routes, and full SAM JSON resources for DynamoDB + Cognito + HTTP API + Lambdas.

## Key Files Added / Updated
- `backend/package.json`, `tsconfig.json`, `vitest.config.ts`, `eslint.config.mjs`, `.env.example`
- `backend/src/shared/*`: `env.ts`, `errors.ts`, `logger.ts`, `pagination.ts`, `response.ts`
- `backend/src/auth/*`: `rbac.ts`, `jwtVerifier.ts`, `authMiddleware.ts`
- `backend/src/repositories/*`: `dynamoClient.ts`, `keys.ts`, `userRepository.ts`, `auditRepository.ts`
- `backend/src/services/*`: `cognitoAuthService.ts`, `userService.ts`
- `backend/src/handlers/*`: `httpUtils.ts`, `health.ts`, `auth.ts`, `users.ts`
- `backend/src/validation/authSchemas.ts`
- `backend/tests/*`: 6 test files (29 tests)
- `infra/sam_template_prod.json`: Added `PlaceTrackTable`, `PlaceTrackUserPool` (`ESSENTIALS` + `EMAIL_OTP`), `PlaceTrackUserPoolClient`, Groups (`TPO`, `RECRUITER`, `STUDENT`), `PlaceTrackHttpApi`, and `HealthFunction` / `AuthFunction` / `UsersFunction` with `esbuild`.
- ADRs & Docs: `ADR-0003`, `ADR-0004`, `docs/API_SPEC.md`, `docs/ACCEPTANCE_MATRIX.md`, `docs/DEPLOYMENT_AWS.md`, `tests/postman/PlaceTrack.postman_collection.json`.

## Known Gaps / Next Milestone
- Live AWS Cognito + SES integration is not deployed yet (verified via unit tests with `jose` RSA keypairs and mocked AWS SDK clients).
- Next Milestone (Milestone 3): Placement Drive CRUD + 1,000-record pagination/search/filter + Student single-apply + Recruiter shortlist/interview/offer state machine.

## Viva Preparation Q&A
1. **Why does Cognito `EMAIL_OTP` require `UserPoolTier: ESSENTIALS` and SES `DEVELOPER` configuration?**
   Native passwordless `USER_AUTH` (`EMAIL_OTP`) is only available on the Cognito Essentials/Plus tier, and AWS requires your own verified Amazon SES identity (`DEVELOPER` email mode) rather than Cognito's built-in default emailer for OTP sign-in codes.
2. **Why verify JWTs in Lambda if API Gateway HTTP API already has a `CognitoJwtAuthorizer`?**
   Defense in depth: API Gateway validates token signature/claims at the edge, while Lambda checks `token_use`, loads the authoritative DynamoDB user record, enforces `status === 'ACTIVE'`, and enforces fine-grained RBAC & ownership rules.
3. **How do you prevent privilege escalation during signup?**
   `signupSchema` uses `.strict()` so passing `role: "TPO"` fails Zod validation with `400`, and `auth.ts` unconditionally hardcodes `role: 'STUDENT'` when writing to DynamoDB. Only an authenticated `TPO` can call `POST /api/v1/users/provision`.
4. **Why HMAC-sign DynamoDB pagination cursors?**
   Raw `LastEvaluatedKey` exposes internal single-table `PK`/`SK`/`GSI*` names and allows clients to forge arbitrary start keys. Base64url + HMAC (`timingSafeEqual`) keeps cursors opaque and tamper-evident.
5. **How does `UserRepository.createUser` ensure atomicity between user profile creation and auditing?**
   It uses `TransactWriteCommand` with `ConditionExpression: 'attribute_not_exists(PK)'` on the profile item and `attribute_not_exists(PK) AND attribute_not_exists(SK)` on the audit item so either both succeed or neither is written.
