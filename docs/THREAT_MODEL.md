# PlaceTrack Threat Model

> Status: Skeleton created in Milestone 1. Detailed controls and test mappings will expand per milestone.

## Core Assets
1. Cognito user identities, JWT tokens, and Email OTP flows.
2. Placement drive configurations, student applications, interview feedback, and offer letters.
3. Private S3 documents (student resumes, offer PDFs).
4. Immutable DynamoDB audit trail and aggregate metrics.
5. Razorpay test-mode secrets and webhook authenticity.

## Trust Boundaries
- Browser / Expo Mobile App <-> Amazon API Gateway (TLS, CORS allowlist, JWT Authorizer, throttling).
- API Gateway <-> AWS Lambda (Zod schema validation, RBAC authorization policy, resource ownership checks).
- AWS Lambda <-> DynamoDB / S3 / Secrets Manager (Least-privilege per-function IAM roles).

## Threat Categories & Planned Mitigations
- **Broken Access Control / IDOR / Role Escalation**: Server-side RBAC policy; public registration locked to `STUDENT`; recruiter scoped strictly to assigned drives; student scoped strictly to own applications/documents.
- **Injection & XSS**: Strict Zod validation; allowlisted DynamoDB filter/sort fields with parameterized `ExpressionAttributeValues`; no `dangerouslySetInnerHTML`.
- **Malicious File Upload**: 5 MB limit, 1 file max, extension + MIME + magic-byte signature validation (PDF/JPG/PNG only), private S3 bucket with Block Public Access and short-lived pre-signed GET URLs.
- **Payment Tampering**: Server-side order creation, constant-time HMAC signature verification, webhook raw-body signature validation, Secrets Manager storage.
- **Abuse / Enumeration**: Generic auth error messages, API Gateway rate throttling, idempotency keys on mutations.
