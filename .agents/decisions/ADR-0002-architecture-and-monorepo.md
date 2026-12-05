# ADR-0002: Monorepo Layout and Serverless AWS Stack

- **Status**: Accepted
- **Date**: 2026-12-04
- **Owner**: PlaceTrack Team

## Context
PlaceTrack requires a Next.js App Router web app, an Expo React Native Android app with offline sync, modular AWS Lambda APIs, DynamoDB single-table persistence, private S3 storage, Cognito Email OTP auth, Postman test collection, and SAM JSON IaC in `/infra/sam_template_prod.json`.

## Decision
1. Maintain all packages in a single Git monorepo (`d:\Campus_Placement_Tracker`) with top-level `/frontend-web`, `/frontend-mobile`, `/backend`, `/infra`, `/tests`, `/docs`, and `/.agents`.
2. Enforce canonical project rules in root `/instructions.md`, supplemented by app-specific `.agents/instructions.md` files in `/frontend-web` and `/frontend-mobile`.
3. Deploy all backend AWS resources in region `ap-south-1` via `/infra/sam_template_prod.json` (JSON format, no EC2), and host `/frontend-web` via AWS Amplify Hosting.

## Alternatives Considered
1. **Separate Git repositories for web and mobile**: Supported by COE guidelines, but increases overhead for synchronizing shared API contracts, Postman specs, and 40-commit tracking across 3 days.
2. **Monorepo (Chosen)**: Single source of truth for contracts, docs, IaC, and tests while still supporting Amplify monorepo app-root (`frontend-web`) and EAS build (`frontend-mobile`).

## Consequences & Trade-offs
- **Pros**: Unified contracts, simpler CI/CD and Postman sync, cohesive commit history.
- **Cons**: Requires careful `.gitignore` and Amplify `appRoot` (`frontend-web`) configuration so web builds stay isolated from mobile/backend dependencies.
