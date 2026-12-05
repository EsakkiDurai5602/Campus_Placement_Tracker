# PlaceTrack — Canonical AI Agent Instructions

## 1. Project Identity & Scope
- **Project**: PlaceTrack (Campus Placement Tracker SaaS) — Problem A.
- **Repository Model**: Single monorepo under `d:\Campus_Placement_Tracker` containing `/frontend-web`, `/frontend-mobile`, `/backend`, `/infra`, `/tests`, `/docs`, and `/.agents`.
- **Roles**: `TPO`, `STUDENT`, `RECRUITER`. All role checks and state transitions are enforced server-side in AWS Lambda.
- **Default AWS Region**: `ap-south-1` (unless changed explicitly by the developer).

## 2. Non-Negotiable Architecture Rules
- **No EC2**: Never provision EC2 instances, ECS on EC2, or self-managed databases.
- **Serverless Backend**: All business APIs run on **AWS Lambda** (Node.js LTS, TypeScript strict) behind **Amazon API Gateway** (HTTP API `/api/v1` + WebSocket API for real-time updates).
- **Database**: **Amazon DynamoDB** single-table design (`PK`, `SK`, sparse `GSI1`–`GSI3`). No MySQL, PostgreSQL, or MongoDB. No table scans in user-facing endpoints.
- **Authentication**: **Amazon Cognito User Pool** with Email OTP verification/sign-in shared across Web and Mobile. Public registration always defaults to `STUDENT`. Never trust unsigned JWT payloads.
- **File Storage**: **Private Amazon S3** (`BlockPublicAccess` enabled, SSE). Downloads always require backend authorization + short-lived pre-signed GET URLs. Uploads support both pre-signed PUT and the COE-mandated Lambda-compatible **Multer** memory-storage route (max 5 MB, 1 file, PDF/JPG/PNG + magic-byte validation).
- **Payments**: **Razorpay test mode only**. Keys live in AWS Secrets Manager / SSM SecureString, never in code or client bundles.
- **IaC**: Valid CloudFormation/SAM JSON strictly at `/infra/sam_template_prod.json`.
- **No Secrets in Git**: Never commit `.env`, AWS keys, JWTs, or Razorpay secrets.

## 3. Code Quality & Testing Rules (TDD)
- **Test-Driven Development**: For every backend feature, write failing tests first (unit + handler + negative auth/validation tests), then implement repository, domain service, and Lambda handler.
- **Coverage**: Target **100%** backend coverage; **70%** is the hard assignment minimum. Always report real measured results.
- **Architecture Flow**:
  - Backend: `Lambda Handler (parse/auth/response) -> Domain Service (business rules/state machine) -> Repository (DynamoDB/S3)`. Keep business logic testable without live AWS calls.
  - Validation: Validate all path, query, header, and body inputs with `zod`.
  - Audit: Every sensitive mutation records an immutable audit event in DynamoDB.

## 4. Mandatory Per-Feature Operating Protocol
1. **Discovery**: Inspect existing code and instructions; list impacted files.
2. **Design & ADR**: Define acceptance criteria, trade-offs, DynamoDB access patterns, API contract, and update `.agents/decisions/`.
3. **Backend TDD**: Write tests -> implement -> verify coverage.
4. **Web & Mobile**: Implement `/frontend-web` and `/frontend-mobile` per their local `.agents/instructions.md`.
5. **Verification**: Run lint, typecheck, tests, build, and `sam validate` / `sam build` as applicable.
6. **Documentation**: Update `docs/API_SPEC.md`, `tests/postman/`, `docs/ACCEPTANCE_MATRIX.md`, and `.agents/history/YYYY-MM-DD-<feature>.md`.
7. **Human Review**: Provide manual verification steps and **wait for user approval before committing or deploying**.

## 5. Git & Commit Policy
- Minimum **40 meaningful commits** using Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `infra:`).
- Never commit automatically without user review, and never create empty/bulk-dump commits.
