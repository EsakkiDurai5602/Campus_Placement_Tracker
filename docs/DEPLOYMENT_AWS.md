# PlaceTrack AWS Deployment Runbook (Windows PowerShell First)

> Status: Skeleton created in Milestone 1. Full step-by-step AWS Console + CLI deployment walkthroughs will be updated as backend resources are added to `infra/sam_template_prod.json`.

## 1. Local Prerequisites (Windows PowerShell)
Verify installed tools:
```powershell
aws --version
sam --version
node --version
npm --version
git --version
```
> **Note**: Prefer AWS CLI v2 (`aws-cli/2.x`) and never use AWS root account keys.

## 2. Configure AWS Identity (Never commit credentials)
Prefer IAM Identity Center (`aws configure sso`) or a dedicated least-privilege IAM user via `aws configure` (region: `ap-south-1`):
```powershell
aws configure
aws sts get-caller-identity
aws configure get region
```

## 3. Validate & Build SAM Template (Safe / Local Only)
```powershell
sam validate --template-file infra/sam_template_prod.json
sam build --template-file infra/sam_template_prod.json
```

## 4. Guided Dev Deployment (Only After Explicit Review)
```powershell
sam deploy --guided --template-file .aws-sam/build/template.yaml
```
Recommended stack name: `placetrack-dev` in `ap-south-1`.
