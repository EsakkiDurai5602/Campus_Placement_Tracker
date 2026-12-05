# ADR-0008: Razorpay Test-Mode Simulation and Secret Management

- **Status**: Accepted
- **Date**: 2026-12-05
- **Owner**: PlaceTrack Team

## Context
PlaceTrack requires an assessment simulation of Razorpay in **test mode only** supporting success, failure, refund, and webhook verification without exposing secrets or blocking core placement applications.

## Decision
1. **Optional Isolated Demo Scenario**:
   - Modeled as an optional campus verification / mock placement-portal registration deposit simulation (`INR`), completely decoupled from `POST /drives/{id}/applications`.
2. **Secrets & Verification**:
   - Test credentials (`keyId`, `keySecret`, `webhookSecret`) are retrieved from **AWS Secrets Manager** (`PaymentSecretArn` parameter) on Lambda cold start/cache—never stored in source code, `.env` committed to Git, or client bundles. Only `rzp_test_*` key ID is returned to clients.
   - Payment signature (`HMAC-SHA256(orderId + "|" + paymentId, keySecret)`) and webhook signature (`HMAC-SHA256(rawBody, webhookSecret)`) are verified with `crypto.timingSafeEqual`.
   - Orders, state transitions (`CREATED -> PAID | FAILED | REFUND_PENDING | REFUNDED`), provider references, and idempotency keys (`IDEMPOTENCY#PAYMENT#<key>`, `IDEMPOTENCY#WEBHOOK#<eventId>`) are stored in DynamoDB.
   - Never fabricates fake provider confirmations when credentials are absent (`503` configuration error returned honestly).
