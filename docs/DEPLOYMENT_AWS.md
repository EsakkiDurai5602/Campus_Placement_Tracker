# PlaceTrack AWS Deployment Runbook (Easy Step-by-Step Windows Guide)

This guide gives **exact AWS Console clicks and PowerShell commands** for deploying PlaceTrack safely without EC2.

---

## Step 1: Verify Your Local Tools (Windows PowerShell)
```powershell
& "C:\Program Files\Amazon\AWSCLIV2\aws.exe" --version
sam --version
node --version
npm --version
eas --version
git --version
```
> **PATH Tip**: If `aws --version` prints `aws-cli/1.x`, move `C:\Program Files\Amazon\AWSCLIV2\` above `C:\Program Files\Amazon\AWSCLI\bin\` in Windows **System Environment Variables -> Path** (or uninstall AWS CLI v1).

---

## Step 2: AWS Console Setup (Do Once Before Deploying)

### 2A. Create an IAM Deployer User (Never Use Root Keys)
1. Open **AWS Console** -> top-right region selector -> choose **Asia Pacific (Mumbai) `ap-south-1`**.
2. Go to **IAM -> Users -> Create user** -> name it `placetrack-deployer`.
3. Attach permissions required for SAM deployment (`CloudFormation`, `Lambda`, `APIGateway`, `DynamoDB`, `S3`, `Cognito`, `SES`, `IAM`, `CloudWatch Logs`, `SecretsManager`).
4. Open the user -> **Security credentials -> Create access key -> Command Line Interface (CLI)** -> copy the Access Key ID and Secret Access Key.
5. Run in PowerShell (writes to `C:\Users\<You>\.aws\credentials`, **never** in `.env` or Git):
   ```powershell
   aws configure
   # AWS Access Key ID: <paste>
   # AWS Secret Access Key: <paste>
   # Default region name: ap-south-1
   # Default output format: json

   aws sts get-caller-identity
   aws configure get region
   ```

### 2B. Verify Email in Amazon SES (Required for Cognito Email OTP)
1. In AWS Console (`ap-south-1`), open **Amazon SES -> Identities -> Create identity -> Email address**.
2. Enter your sender email address and click **Create identity**.
3. Open your email inbox and click the AWS SES verification link.
4. Back in SES, copy the **Identity ARN** (`arn:aws:ses:ap-south-1:<ACCOUNT_ID>:identity/you@example.com`).
5. **SES Sandbox Note**: While in Sandbox, also create & verify the email addresses you will use for your test Student, Recruiter, and TPO accounts in **SES -> Identities** so OTPs deliver cleanly.

### 2C. Optional Razorpay Test-Mode Secret in AWS Secrets Manager
1. In **Razorpay Dashboard (Test Mode)** -> **Account & Settings -> API Keys**, generate test keys (`rzp_test_...`).
2. In AWS Console (`ap-south-1`) -> **Secrets Manager -> Store a new secret -> Other type of secret (Plaintext)**:
   ```json
   {
     "keyId": "rzp_test_REPLACE",
     "keySecret": "REPLACE_TEST_SECRET",
     "webhookSecret": "REPLACE_TEST_WEBHOOK_SECRET"
   }
   ```
3. Name it `placetrack/dev/razorpay-test` and copy its **Secret ARN**. (Leave `PaymentSecretArn` empty if skipping live Razorpay testing.)

### 2D. Billing Safety Alert
1. Open **AWS Billing and Cost Management -> Budgets -> Create budget** -> **Zero spend budget** (or \$5 alert) to prevent unexpected charges.

---

## Step 3: Validate & Build Backend with AWS SAM
From `d:\Campus_Placement_Tracker`:
```powershell
npm run sam:validate:lint
sam build --template-file infra/sam_template_prod.json --cached
```
Confirm `Build Succeeded` before deploying.

---

## Step 4: Deploy Backend Stack (`placetrack-dev`)
Run guided deploy and inspect the CloudFormation change set before confirming `y`:
```powershell
sam deploy --guided --template-file .aws-sam/build/template.yaml
```
Enter these values when prompted:
- **Stack Name**: `placetrack-dev`
- **AWS Region**: `ap-south-1`
- **Parameter Environment**: `dev`
- **Parameter AllowedWebOrigins**: `http://localhost:3000` *(later add your Amplify URL, comma-separated)*
- **Parameter SesSenderEmail**: `<your verified SES email>`
- **Parameter SesEmailIdentityArn**: `<your verified SES ARN>`
- **Parameter TableSuffix**: `data`
- **Parameter BucketSuffix**: `documents`
- **Parameter PaymentSecretArn**: `<Secrets Manager ARN or leave blank>`
- **Parameter CursorSigningSalt**: `<random 24+ char string>`
- **Allow SAM CLI IAM role creation / Save arguments to samconfig.toml**: `Y` *(note `samconfig.toml` is gitignored)*.

Inspect outputs after deployment completes:
```powershell
aws cloudformation describe-stacks --stack-name placetrack-dev --region ap-south-1 --query "Stacks[0].Outputs" --output table
```
Save these exact output values:
- `ApiBaseUrl` (append `/api/v1`)
- `WebSocketUrl`
- `UserPoolId`
- `UserPoolClientId`
- `TableName`
- `DocumentsBucketName`

---

## Step 5: Seed 1,000+ Synthetic Records & Provision First TPO User
1. Seed 1,100 synthetic records (50 drives, 100 students, 950 applications + dashboard counters):
   ```powershell
   cd d:\Campus_Placement_Tracker\backend
   npm run seed:dev -- --table <TableName> --env dev --confirm
   ```
2. Bootstrap your first **TPO** user in Cognito & DynamoDB (via AWS CLI after signup, or `aws cognito-idp admin-create-user` + `admin-add-user-to-group --group-name TPO` + inserting the `USER#<sub>` `PROFILE` item with `role: "TPO"` in DynamoDB Console). Once one TPO exists, use `POST /api/v1/users/provision` (or `/tpo/audit` UI) to create Recruiters!

---

## Step 6: Where to Put Stack Outputs in Your Project
1. **Web App (`docs/DEPLOYMENT_AMPLIFY.md`)**:
   - In **AWS Amplify Console** (`ap-south-1`), connect GitHub repo `Campus_Placement_Tracker`, branch `main`, monorepo app root `frontend-web`.
   - Add public env vars: `NEXT_PUBLIC_AWS_REGION=ap-south-1`, `NEXT_PUBLIC_API_BASE_URL=<ApiBaseUrl>/api/v1`, `NEXT_PUBLIC_WS_BASE_URL=<WebSocketUrl>`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID=<UserPoolId>`, `NEXT_PUBLIC_COGNITO_CLIENT_ID=<UserPoolClientId>`.
   - After Amplify gives you `https://main.<appId>.amplifyapp.com`, re-run `sam deploy` updating `AllowedWebOrigins` to `http://localhost:3000,https://main.<appId>.amplifyapp.com`.
2. **Mobile APK (`docs/DEPLOYMENT_MOBILE_APK.md`)**:
   - In `frontend-mobile/`, configure `EXPO_PUBLIC_*` variables in EAS (`eas env:create` or `eas.json`) with the same `ApiBaseUrl`, `WebSocketUrl`, `UserPoolId`, `UserPoolClientId`, then run `eas build --platform android --profile preview`.
3. **Postman (`tests/postman/`)**:
   - Import `PlaceTrack.postman_collection.json` and duplicate `PlaceTrack.postman_environment.json.example` -> set `baseUrl` to `<ApiBaseUrl>/api/v1` and `cognitoClientId` to `<UserPoolClientId>`.

---

## Step 7: Post-Deploy Verification & Safe Teardown
- Verify `GET <ApiBaseUrl>/api/v1/health` returns `200`.
- Confirm **zero EC2 instances** exist: `aws ec2 describe-instances --region ap-south-1`.
- Confirm **S3 Block Public Access** is `true` on `DocumentsBucketName`.
- **Teardown disposable dev stack only if needed** (destructive — requires confirmation):
  ```powershell
  sam delete --stack-name placetrack-dev --region ap-south-1
  ```
