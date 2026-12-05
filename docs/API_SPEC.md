# PlaceTrack API Specification (`/api/v1`)

Base URL: `<API_BASE_URL>/api/v1` (Amazon API Gateway HTTP API)

> Status: Skeleton created in Milestone 1. Route contracts will be finalized before backend TDD implementation in Milestone 2+.

## Standard Response Envelope
- **Success**: `{ "success": true, "data": ..., "meta": { "requestId": "...", "nextCursor": "..." } }`
- **Error**: `{ "success": false, "error": { "code": "...", "message": "...", "requestId": "..." } }`

## Planned Route Families
- **Auth & Profile**: `GET /auth/me`, `GET /users/me`, `PATCH /users/me`
- **Drives**: `GET /drives`, `POST /drives`, `GET /drives/{driveId}`, `PATCH /drives/{driveId}`, `POST /drives/{driveId}/publish`, `POST /drives/{driveId}/close`
- **Applications**: `GET /drives/{driveId}/applications`, `POST /drives/{driveId}/applications`, `GET /users/me/applications`, `GET /applications/{applicationId}`, `PATCH /applications/{applicationId}/status`
- **Interviews & Offers**: `GET /applications/{applicationId}/rounds`, `POST /applications/{applicationId}/rounds`, `PATCH /applications/{applicationId}/rounds/{roundId}`, `POST /applications/{applicationId}/offer`, `GET /applications/{applicationId}/offer`
- **Documents**: `POST /documents/upload` (Lambda-compatible Multer 5 MB path), `POST /documents/upload-url`, `POST /documents/{documentId}/complete`, `POST /documents/{documentId}/download-url`
- **Notifications**: `GET /notifications`, `PATCH /notifications/{notificationId}/read`
- **Dashboard & Audit**: `GET /dashboard/summary`, `GET /dashboard/daily`, `GET /audit`
- **Payments (Test Mode Only)**: `POST /payments/orders`, `POST /payments/verify`, `POST /payments/refunds`, `POST /payments/webhook`
