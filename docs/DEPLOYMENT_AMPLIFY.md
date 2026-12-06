# PlaceTrack Web Hosting Runbook (AWS Amplify Hosting)

This guide explains **exactly what to configure in AWS Amplify Console** to deploy `frontend-web` (Next.js App Router `15.5.15+`).

---

## 1. Repository Build Configuration (`amplify.yml`)
Root [amplify.yml](file:///D:/Campus_Placement_Tracker/amplify.yml) is configured for a monorepo with `appRoot: frontend-web`, running `npm ci` and `npm run build` and outputting `.next`.

## 2. Step-by-Step AWS Amplify Console Setup
1. Push your reviewed commits to GitHub (`https://github.com/EsakkiDurai5602/Campus_Placement_Tracker`).
2. Open **AWS Console** in region **`ap-south-1` (Mumbai)** -> **AWS Amplify -> Create new app -> Host web app**.
3. Choose **GitHub**, authorize AWS Amplify, select repository `Campus_Placement_Tracker`, and choose branch `main`.
4. Check **"My app is a monorepo"** and enter **`frontend-web`** as the monorepo root directory.
5. Confirm Amplify detects the Next.js SSR build (`amplify.yml`).
6. Open **App settings -> Environment variables** and add **only public configuration** (from your `placetrack-dev` SAM stack outputs):
   - `NEXT_PUBLIC_AWS_REGION`: `ap-south-1`
   - `NEXT_PUBLIC_API_BASE_URL`: `https://<API_ID>.execute-api.ap-south-1.amazonaws.com/api/v1`
   - `NEXT_PUBLIC_WS_BASE_URL`: `wss://<WS_API_ID>.execute-api.ap-south-1.amazonaws.com/dev`
   - `NEXT_PUBLIC_COGNITO_USER_POOL_ID`: `<UserPoolId>`
   - `NEXT_PUBLIC_COGNITO_CLIENT_ID`: `<UserPoolClientId>`
   > **Security Rule**: Never add AWS access keys, `CURSOR_SIGNING_SALT`, or Razorpay secrets to Amplify frontend environment variables.
7. Click **Save and deploy**.
8. Copy the live `https://main.<appId>.amplifyapp.com` URL and update your SAM `AllowedWebOrigins` parameter (`http://localhost:3000,https://main.<appId>.amplifyapp.com`) so API Gateway and S3 CORS allow the hosted domain.
9. Run Lighthouse on the deployed URL and verify performance (`>85`) and load time (`<2s`).

---

## 3. Live Deployment Record
- **Hosted Amplify URL**: `https://campus-placement-tracker.amplify.app/`
- **Backend Region**: `ap-southeast-2` (Sydney — AWS account SCP `RegionFloor` region)
- **Live Public Env Vars**:
  - `NEXT_PUBLIC_AWS_REGION`: `ap-southeast-2`
  - `NEXT_PUBLIC_API_BASE_URL`: `https://698znehgx0.execute-api.ap-southeast-2.amazonaws.com/api/v1`
  - `NEXT_PUBLIC_WS_BASE_URL`: `wss://1gam9n8qn7.execute-api.ap-southeast-2.amazonaws.com/dev`
  - `NEXT_PUBLIC_COGNITO_USER_POOL_ID`: `ap-southeast-2_E72UybJdX`
  - `NEXT_PUBLIC_COGNITO_CLIENT_ID`: `1mhepps4j6e43iane276bcq5cs`
