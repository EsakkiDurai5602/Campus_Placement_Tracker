# ADR-0007: Private S3 Document Storage, Magic-Byte Validation, and Multer vs. Pre-Signed Upload

- **Status**: Accepted
- **Date**: 2026-12-05
- **Owner**: PlaceTrack Team

## Context
PlaceTrack must allow students to upload resumes/certificates and recruiters/TPO to issue offer PDFs with strict constraints: private S3 bucket (Block Public Access ON), maximum 5 MB, PDF/JPG/PNG only, magic-byte validation, short-lived pre-signed download URLs, and compliance with the COE guide's explicit requirement to use **Multer** while storing the resulting S3 key in DynamoDB.

## Decision
1. **Private S3 Bucket (`PlaceTrackDocumentsBucket`)**:
   - `PublicAccessBlockConfiguration` set to `true` for all four flags, `BucketOwnerEnforced` object ownership, AES256 server-side encryption, and origin-restricted CORS.
   - Canonical key format: `<env>/users/<userId>/<documentId>/<safeFilename>` (never trusts client-supplied paths).
2. **Dual Upload Paths**:
   - **COE Multer Proxy Path (`POST /api/v1/documents/upload`)**: Uses `multer` with `memoryStorage()`, `limits: { fileSize: 5 * 1024 * 1024, files: 1 }`, converting the Lambda API Gateway HTTP API event body into an `IncomingMessage`-compatible stream. Validates file extension, MIME type, and leading magic bytes (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`) before calling `PutObjectCommand` and saving metadata + S3 key + SHA-256 checksum in DynamoDB.
   - **Direct Pre-Signed Path (`POST /api/v1/documents/upload-url` + `POST /api/v1/documents/{id}/complete`)**: Generates a 60-second pre-signed `PutObject` URL, then verifies actual S3 size/type via `HeadObjectCommand` on completion.
3. **Authorized Download (`POST /api/v1/documents/{id}/download-url`)**:
   - Checks RBAC and ownership (owning Student, TPO, or Recruiter assigned to the related drive) and returns a 60-second pre-signed `GetObject` URL. Signed URLs are never stored in DynamoDB or logged.

## Trade-offs Documented
- **Multer in Lambda**: Adds ~33% base64 overhead through API Gateway HTTP API (10 MB payload cap / Lambda 6 MB synchronous cap), so strict 5 MB max is safe and keeps disk untouched (`memoryStorage` only). Direct pre-signed PUT scales better for larger objects and is preserved alongside the COE-mandated Multer route.
