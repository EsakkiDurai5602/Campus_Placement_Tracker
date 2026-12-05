# PlaceTrack Web Hosting Runbook (AWS Amplify Hosting)

> Status: Skeleton created in Milestone 1.

## Overview
- **Frontend**: `frontend-web` (Next.js App Router) is deployed via **AWS Amplify Hosting** connected to `https://github.com/EsakkiDurai5602/Campus_Placement_Tracker` (`main` branch), with monorepo app root set to `frontend-web`.
- **Backend**: Deployed separately via AWS SAM (`infra/sam_template_prod.json`).

## Public Environment Variables (Amplify Console)
Only public configuration is added to Amplify Hosting:
- `NEXT_PUBLIC_AWS_REGION=ap-south-1`
- `NEXT_PUBLIC_API_BASE_URL=<Actual API Gateway URL from SAM Outputs>`
- `NEXT_PUBLIC_WS_BASE_URL=<Actual WebSocket URL from SAM Outputs>`
- `NEXT_PUBLIC_COGNITO_USER_POOL_ID=<Actual UserPoolId from SAM Outputs>`
- `NEXT_PUBLIC_COGNITO_CLIENT_ID=<Actual UserPoolClientId from SAM Outputs>`
