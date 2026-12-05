# PlaceTrack Architecture & AWS Cost Estimate

## 1. Serverless Architecture (No EC2)

```text
  [Next.js Web (AWS Amplify Hosting)]       [Expo Android APK (SQLite + SecureStore)]
                   |                                           |
                   +-------------------+-----------------------+
                                       |
                   +-------------------+-------------------+
                   |                                       |
                   v                                       v
     [API Gateway HTTP API (/api/v1)]       [API Gateway WebSocket API]
      - Cognito JWT Authorizer               - $connect JWT Verification
      - Rate Throttling + CORS               - Targeted Status Push
                   |                                       |
                   +-------------------+-------------------+
                                       |
                                       v
                        [Modular AWS Lambda Functions]
     (health, auth, users, drives, applications, notifications,
      dashboard, documents [Multer 5MB], payments, websocket)
           |                 |                  |                  |
           v                 v                  v                  v
    [DynamoDB Single     [Private S3       [Amazon SES]     [Secrets Manager]
     Table + 3 GSIs]      Documents]       (Email OTP &     (Razorpay Test
     (PITR + TTL)        (AES256 + Signed   Alerts)          Mode Keys Only)
                          URLs)
```

## 2. Service Responsibilities
- **AWS Amplify Hosting**: Hosts `frontend-web` (Next.js App Router 15.5.x SSR/RSC).
- **Expo EAS Build**: Compiles `frontend-mobile` into an installable Android `.apk`.
- **Amazon Cognito (`ESSENTIALS` tier)**: Passwordless `EMAIL_OTP` + signup OTP shared across Web and Mobile.
- **Amazon API Gateway (HTTP API + WebSocket API)**: Edge JWT verification, CORS allowlisting, rate throttling, and real-time push connections.
- **AWS Lambda (Node.js 22 ARM64, TypeScript strict)**: Domain validation (`zod`), centralized RBAC, state machines, Multer memory-storage S3 upload, and Razorpay HMAC verification.
- **Amazon DynamoDB**: Single-table design (`PK`, `SK`, `GSI1`–`GSI3`), `PAY_PER_REQUEST`, PITR enabled, TTL on ephemeral records, immutable audit events.
- **Private Amazon S3**: All public access blocked, `BucketOwnerEnforced`, `AES256`, short-lived 60s pre-signed GET/PUT URLs.
- **CloudWatch Logs & Tracing**: Structured JSON logs with sensitive-field redaction and X-Ray active tracing.

## 3. AWS Monthly Cost Estimate (`ap-south-1` Mumbai)
Assumptions for assessment / small campus workload (~500 students, ~100,000 API requests/month, 1 GB DynamoDB, 5 GB S3 documents, ~2,000 SES emails/month):

| AWS Service | Assessment Volume | Free Tier Coverage | Estimated Post-Free-Tier Monthly Cost |
| :--- | :--- | :--- | :--- |
| AWS Lambda (ARM64, 256 MB) | 100k invocations, 150ms avg | 1M requests + 400k GB-sec free | **\$0.00** (~\$0.10 beyond free tier) |
| API Gateway HTTP + WebSocket | 100k HTTP + 20k WS msgs | 1M HTTP + 1M WS free (12 mo) | **\$0.00** (~\$0.15 beyond free tier) |
| DynamoDB (`PAY_PER_REQUEST`) | 1 GB + ~150k reads/writes | 25 GB + 25 RCU/WCU always free | **\$0.00** (~\$0.50 beyond free tier) |
| Amazon S3 (Private Documents) | 5 GB + 5k PUT/GET | 5 GB + 20k GET / 2k PUT (12 mo) | **\$0.00** (~\$0.15 beyond free tier) |
| Amazon Cognito (`ESSENTIALS`) | <10,000 MAUs | 10,000 MAUs free on Essentials | **\$0.00** |
| Amazon SES | 2,000 emails | \$0.10 per 1,000 emails | **\$0.20** |
| Secrets Manager (optional) | 1 Razorpay test secret | 30-day trial | **\$0.40** (or \$0.00 if omitted) |
| AWS Amplify Hosting | 1 app, <5 GB served | Free tier / ~\$0.15/GB | **\$0.00 – \$1.00** |
| **Total Estimated Monthly** | | | **~\$0.20 – \$2.00 / month** |
