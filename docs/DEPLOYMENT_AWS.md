# PlaceTrack AWS Deployment Runbook (Windows PowerShell + AWS Console Guide)

This guide explains **what you must set up in AWS Console** and **exact PowerShell commands** to deploy PlaceTrack cleanly without EC2.

---

## 1. Local Prerequisites (Windows PowerShell)
Verify installed tools:
```powershell
& "C:\Program Files\Amazon\AWSCLIV2\aws.exe" --version
sam --version
node --version
npm --version
git --version
```
> **PATH Tip**: If plain `aws --version` shows `aws-cli/1.x`, move `C:\Program Files\Amazon\AWSCLIV2\` above `C:\Program Files\Amazon\AWSCLI\bin\` in Windows **Environment Variables -> Path** (or uninstall AWS CLI v1).

---

## 2. Step-by-Step AWS Console Setup (Before First Deploy)

### Step A: Create a Least-Privilege IAM Deployment User (Never Use Root)
1. Sign in to **AWS Console** (`ap-south-1` Mumbai).
2. Open **IAM -> Users -> Create user** (e.g., `placetrack-deployer`).
3. Do **not** use the root user. Attach scoped permissions needed for CloudFormation/SAM (`CloudFormation`, `Lambda`, `APIGateway`, `DynamoDB`, `S3`, `Cognito`, `SES`, `IAM` role creation for stack, `CloudWatch Logs`) — or use **IAM Identity Center** (`aws configure sso`).
4. Under **Security credentials -> Create access key** (CLI), copy the Access Key ID and Secret Access Key.
5. Configure locally in PowerShell (this writes to `C:\Users\<You>\.aws\credentials`, **never** in `.env` or Git):
   ```powershell
   aws configure
   # Default region name: ap-south-1
   # Default output format: json
   aws sts get-caller-identity
   aws configure get region
   ```

### Step B: Verify Your Email in Amazon SES (Required for Cognito Email OTP)
Cognito's native `EMAIL_OTP` passwordless sign-in requires a verified **Amazon SES** identity in `ap-south-1`:
1. In AWS Console, select region **Asia Pacific (Mumbai) `ap-south-1`**.
2. Open **Amazon SES -> Identities -> Create identity -> Email address**.
3. Enter your sender email (e.g., your Gmail/college project email) and click **Create identity**.
4. Open the verification email in your inbox and click the verification link.
5. Copy the **Identity ARN** from SES (looks like `arn:aws:ses:ap-south-1:<ACCOUNT_ID>:identity/you@example.com`).
6. **Important (SES Sandbox)**: While in SES Sandbox, also verify the test Student / Recruiter / TPO email addresses in **SES -> Identities** so OTP and notification emails deliver cleanly!

### Step C: Set a Billing Alarm (Recommended)
1. Open **AWS Billing and Cost Management -> Budgets -> Create a budget** (Zero-spend or ₹500 / \$5 monthly alert).

### Step D: Optional Razorpay Test-Mode Secret (AWS Secrets Manager)
1. Log in to **Razorpay Dashboard -> Switch to Test Mode -> Account & Settings -> API Keys** and generate **Test Keys** (`rzp_test_...`). Never use live keys.
2. In **AWS Console (`ap-south-1`) -> Secrets Manager -> Store a new secret -> Other type of secret (Plaintext)**:
   ```json
   {
     "keyId": "rzp_test_REPLACE",
     "keySecret": "REPLACE_TEST_SECRET",
     "webhookSecret": "REPLACE_TEST_WEBHOOK_SECRET"
   }
   ```
3. Name it `placetrack/dev/razorpay-test` and copy its **Secret ARN** into `PaymentSecretArn` when running `sam deploy`.

---

## 3. Validate & Build Locally (Safe — No AWS Charges)
```powershell
npm run sam:validate:lint
npm run sam:build
```

## 4. Guided Dev Deployment (Only When Ready & Explicitly Approved)
```powershell
sam deploy --guided --template-file .aws-sam/build/template.yaml
```
Use stack name `placetrack-dev`, region `ap-south-1`, and pass your verified `SesSenderEmail` and `SesEmailIdentityArn`.
Never commit `samconfig.toml` or any `.env` files to Git.
