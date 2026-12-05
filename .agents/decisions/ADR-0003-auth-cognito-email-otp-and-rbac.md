# ADR-0003: Amazon Cognito Email OTP Authentication and Server-Side RBAC

- **Status**: Accepted
- **Date**: 2026-12-05
- **Owner**: PlaceTrack Team

## Context
PlaceTrack requires passwordless email + OTP registration verification and login shared across Web (Next.js) and Mobile (Expo React Native), with strict role isolation across `STUDENT`, `RECRUITER`, and `TPO`.

## Decision
1. Use **Amazon Cognito User Pool** configured with `UserPoolTier: "ESSENTIALS"`, `UsernameAttributes: ["email"]`, `AutoVerifiedAttributes: ["email"]`, and `Policies.SignInPolicy.AllowedFirstAuthFactors: ["EMAIL_OTP", "PASSWORD"]`.
2. **Registration & Sign-In Flows**:
   - Registration uses Cognito `SignUp` + `ConfirmSignUp` (email OTP verification) and `ResendConfirmationCode`. Public registration always creates a `STUDENT` profile; any `role` field in the request body is rejected/ignored.
   - Sign-in uses Cognito `InitiateAuth` with `AuthFlow: "USER_AUTH"` and `PREFERRED_CHALLENGE: "EMAIL_OTP"`, followed by `RespondToAuthChallenge` (`ChallengeName: "EMAIL_OTP"`).
   - SES prerequisite: Cognito native `EMAIL_OTP` sign-in requires `EmailConfiguration.EmailSendingAccount = "DEVELOPER"` backed by a verified Amazon SES identity (`SesEmailIdentityArn`). Template supports a parameter/condition so local `sam validate` works cleanly before deployment, and deployment docs instruct verifying the SES sender before enabling live `EMAIL_OTP`.
3. **JWT Verification & RBAC**:
   - API Gateway HTTP API validates Cognito JWTs at the edge via `CognitoJwtAuthorizer`.
   - Lambda handlers additionally verify the JWT (issuer, audience/client ID, `token_use`, expiry, JWKS signature) and load the authoritative user record + role from DynamoDB (`USER#<sub_or_id>`), enforcing a centralized RBAC permission policy (`backend/src/auth/rbac.ts`).
   - TPO/Recruiter accounts can only be provisioned by an authenticated `TPO` via `POST /api/v1/users/provision`.

## Alternatives Considered
1. **Custom DynamoDB OTP + self-signed JWT**: Rejected because the specification requires Amazon Cognito and warns against custom auth shortcuts.
2. **Cognito Custom Auth Lambda Triggers (`DefineAuthChallenge`/`CreateAuthChallenge`)**: Viable fallback if an account cannot enable `ESSENTIALS` tier, but native `EMAIL_OTP` avoids extra trigger Lambdas and keeps auth standard.

## Consequences & Trade-offs
- **Pros**: Shared Web/Mobile identity, zero passwords stored in DynamoDB, automatic Cognito OTP expiration/throttling, defense-in-depth RBAC.
- **Cons**: Requires SES sender verification (and verified test recipient emails while in SES Sandbox) and `ESSENTIALS` tier on Cognito User Pool.
