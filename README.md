# PlaceTrack — Campus Placement Tracker SaaS (Problem A)

PlaceTrack is a serverless Campus Placement Tracker SaaS built for **Cybernetics Software Pvt. Ltd. (Junior Software Developer Assessment — Problem A)**.

## Roles
- **TPO (Training & Placement Officer)**: Creates, publishes, pauses, closes, and archives placement drives; assigns recruiters; views dashboards and immutable audit logs.
- **Student**: Browses eligible published drives, applies once per drive, uploads allowed documents (PDF/JPG/PNG ≤ 5 MB), tracks application timeline and interview schedules, and views offers.
- **Recruiter**: Reviews applicants for assigned drives only, shortlists/rejects candidates, manages interview rounds, and records outcomes/offers.

## Architecture (AWS Serverless — No EC2)
- **Web (`/frontend-web`)**: Next.js App Router + TypeScript strict + Tailwind CSS (AWS Amplify Hosting)
- **Mobile (`/frontend-mobile`)**: React Native Expo + TypeScript + SQLite offline cache & outbox sync (EAS Android APK)
- **Backend (`/backend`)**: Modular AWS Lambda (Node.js LTS, TypeScript strict) behind Amazon API Gateway (HTTP API + WebSocket API)
- **Database & Storage**: Amazon DynamoDB single-table design + Private Amazon S3 bucket (short-lived pre-signed URLs + Lambda-compatible Multer upload path)
- **Auth & Notifications**: Amazon Cognito User Pool (Email OTP shared across web & mobile) + Amazon SES
- **IaC (`/infra`)**: AWS SAM JSON template at `infra/sam_template_prod.json`

## Monorepo Layout
- `frontend-web/` — Next.js App Router web application
- `frontend-mobile/` — React Native Expo mobile application
- `backend/` — AWS Lambda functions, domain services, repositories, and tests
- `infra/` — AWS SAM JSON template (`sam_template_prod.json`) and deployment helpers
- `tests/` — Postman collection (`tests/postman/`), security/integration tests, and seed scripts
- `docs/` — Architecture, API specification, threat model, deployment runbooks, and acceptance matrix
- `.agents/` — Skills, decision records (ADRs), and dated implementation history

## Current Milestone Status
- **Milestone 1 (Repository Foundation)**: In review (skeleton, governance, docs, Postman template, and SAM JSON baseline).
- **Local Setup (<10 min)**: *To be populated as backend, web, and mobile packages are initialized in Milestones 2–4.*
- **Hosted Web URL**: *Not yet deployed.*
- **Android APK Link**: *Not yet built.*
- **AWS Cost Estimate & One-More-Week Plan**: *Will be finalized alongside the full SAM stack and deployment.*
