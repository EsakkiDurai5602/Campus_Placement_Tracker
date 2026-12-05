# PlaceTrack 3-Minute Public Demo Script

> **Rules**: Use **synthetic accounts only**. Never show AWS console credentials, live secrets, or OTP codes for real personal accounts. Keep slides out—show the working product end-to-end.

## 0:00 – 0:25 | Intro & Architecture (25s)
- Open the hosted **AWS Amplify Web App** landing page.
- Briefly state: *"PlaceTrack (Problem A) is a 100% serverless Campus Placement Tracker built on Next.js, Expo Android, Cognito Email OTP, API Gateway HTTP + WebSocket, Lambda, DynamoDB single-table, and private S3 — zero EC2."*

## 0:25 – 1:10 | Student Flow & Private Multer S3 Upload (45s)
- Log in as **Synthetic Student** via Email OTP.
- Open `/student`, demonstrate company prefix search + department filter + pagination across the **1,000+ seeded records**.
- Open a published drive -> upload a PDF resume via the **Multer 5 MB** uploader (briefly show an invalid file type or >5 MB being rejected, then valid PDF succeeding) -> submit application -> open `/student/applications` showing `APPLIED` and `Live Sync` green indicator.

## 1:10 – 1:50 | Recruiter Update Visible Live Without Refresh (40s)
- Side-by-side (or second browser window), log in as **Assigned Recruiter** on `/recruiter`.
- Click **Shortlist** (and schedule an interview round) on the Student's application.
- Point back to the **Student** window: status pill automatically updates to `SHORTLISTED` via **API Gateway WebSocket** without pressing browser refresh.
- Show **TPO Dashboard** (`/tpo`) with Recharts status-wise & daily counts + `/tpo/audit` immutable log.

## 1:50 – 2:35 | Android APK Offline-First Sync (45s)
- Switch to the installed **PlaceTrack Android APK** on the phone/emulator (logged into the same Cognito student account).
- Enable **Airplane Mode** -> show the yellow `Offline Mode — Showing Cached SQLite Data` banner + `Last synced` timestamp.
- View cached drives, open a drive, tap **Queue Application Offline** -> show `PENDING SYNC` in Applications & SQLite Outbox screen.
- Turn **Network back ON** -> tap/watch auto-sync transition the outbox item from `PENDING_SYNC` to `SYNCED` (idempotent UUID key).

## 2:35 – 3:00 | Razorpay Test-Mode Failure Path & Close (25s)
- On `/student/payments` (`RAZORPAY TEST MODE ONLY`), create a test order -> click **Simulate Signature Failure** -> show backend `401` verification failure & `FAILED` order state recorded honestly.
- Conclude with GitHub repo + Postman collection summary.
