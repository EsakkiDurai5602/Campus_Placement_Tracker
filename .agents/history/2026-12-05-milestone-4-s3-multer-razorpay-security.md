# Milestone 4 — Private S3 (Multer 5 MB + Pre-Signed URLs), Razorpay Test-Mode, Security Tests & CI (2026-12-05)

## Summary
Completed the remaining backend modules using TDD: private S3 bucket with Block Public Access, Lambda-compatible Multer memory-storage 5 MB upload + magic-byte validation, pre-signed PUT/GET flow, Razorpay test-mode order/verify/refund/webhook simulation via Secrets Manager, rate limiting & injection security tests, Postman collection coverage for all APIs, and GitHub Actions CI.

## Key Files Added / Updated
- ADRs: `ADR-0007-s3-multer-and-presigned-documents.md`, `ADR-0008-razorpay-test-mode-simulation.md`
- Services & Security: `fileValidation.ts`, `razorpaySecrets.ts`, `rateLimiter.ts`, `documentAndPaymentSchemas.ts`
- Repositories: `documentRepository.ts`, `paymentRepository.ts`
- Lambda Handlers: `documents.ts`, `payments.ts`
- Infrastructure & CI: `infra/sam_template_prod.json` (`PlaceTrackDocumentsBucket`, `DocumentsFunction`, `PaymentsFunction`), `.github/workflows/ci.yml`
- Tests: `documentsAndMulter.test.ts`, `paymentsRazorpay.test.ts`, `securityAndValidation.test.ts`
- Docs & Postman: `docs/API_SPEC.md`, `docs/ACCEPTANCE_MATRIX.md`, `tests/postman/PlaceTrack.postman_collection.json`

## Viva Preparation Q&A
1. **Why validate magic bytes in addition to file extension and MIME type?**
   Clients can rename `evil.svg` or `payload.exe` to `resume.pdf` and spoof `Content-Type: application/pdf`. Checking leading bytes (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47`) prevents disguised HTML/SVG/executables from entering S3.
2. **What is the trade-off between Multer upload through API Gateway/Lambda vs. direct pre-signed S3 PUT?**
   Multer parses `multipart/form-data` inside Lambda memory (`memoryStorage` with a strict 5 MB cap), adding base64 overhead through API Gateway (10 MB limit) and Lambda (6 MB synchronous limit), whereas direct pre-signed S3 PUT streams bytes directly to S3. PlaceTrack implements both so COE's Multer requirement and scalable pre-signed access are both satisfied.
3. **Why must S3 signed URLs never be stored in DynamoDB?**
   Pre-signed URLs contain temporary AWS credentials (`X-Amz-Signature`) and bypass per-request RBAC checks if cached indefinitely. Storing only the private `s3Key` lets the backend re-check authorization before issuing a fresh 60-second signed GET URL.
4. **How are Razorpay payments verified safely?**
   The client never receives `keySecret` and cannot assert payment success; the backend computes `HMAC-SHA256(orderId + "|" + paymentId, keySecret)` with `timingSafeEqual` and verifies amount/currency against the DynamoDB order.
5. **How are duplicate Razorpay webhooks handled?**
   `PaymentRepository.claimWebhookEvent` atomically puts `IDEMPOTENCY#RAZORPAY_WEBHOOK#<eventId>` with `attribute_not_exists(PK)`, ignoring duplicate deliveries cleanly.
