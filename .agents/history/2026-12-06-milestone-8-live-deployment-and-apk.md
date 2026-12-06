# Milestone 8 — Live AWS Deployment, Amplify Web Hosting & Android APK (2026-12-06)

## Summary
Deployed and verified the full **PlaceTrack** stack live across AWS, AWS Amplify Hosting, and Expo EAS Build:

1. **AWS Serverless Stack (`placetrack-dev`, `ap-southeast-2` Sydney)**:
   - HTTP API: `https://698znehgx0.execute-api.ap-southeast-2.amazonaws.com/api/v1` (`GET /api/v1/health` -> `200 OK`, CORS verified for `https://campus-placement-tracker.amplify.app` and `http://localhost:3000`).
   - WebSocket API: `wss://1gam9n8qn7.execute-api.ap-southeast-2.amazonaws.com/dev`.
   - Cognito User Pool (`ap-southeast-2_E72UybJdX`, Client `1mhepps4j6e43iane276bcq5cs`) configured with `COGNITO_DEFAULT` (`no-reply@verificationemail.com`) so Email OTP works reliably without SES Sandbox delivery blocks; live signup + Email OTP confirmation verified (`esakkidurai5600@gmail.com`).
   - DynamoDB Single-Table (`placetrack-dev-data`): seeded with `3,026` items across 50 placement drives, 100 synthetic students, and 950 applications (`seed:dev`).
   - Private S3 Bucket (`placetrack-dev-documents-347347684472`): all 4 `PublicAccessBlockConfiguration` settings verified `true`.
2. **Hosted Web App (AWS Amplify)**:
   - Live at `https://campus-placement-tracker.amplify.app/` (`HTTP/1.1 200 OK`), with valid W3C CSP `connect-src`, whitespace-trimmed public URL config, and keyed signup/login OTP form steps.
3. **Android APK (Expo EAS Build)**:
   - EAS Build `fccba8ed-d1fc-441c-860a-49b0a0e6638a` (`FINISHED`, `95.72 MB`), `SHA-256`: `EE0D81B3BC04343B1496D486E094029920BF9AF03AAFBF581D47AF30B419606F`.
   - Uploaded to Google Drive folder: `https://drive.google.com/drive/folders/1bnz9jutG1MR1g4d06KaS_L5u5yemsFEe?usp=sharing`.

## Remaining Submission Step (Manual Recording & Form Submit)
1. Install `PlaceTrack.apk` on a physical Android phone and verify offline SQLite + Airplane Mode sync (`docs/DEPLOYMENT_MOBILE_APK.md`), run Postman E2E / Lighthouse (`>85`) if required, and record the 3-minute public demo walkthrough (`docs/DEMO_SCRIPT.md`).
2. Add the recorded 3-minute demo link to `README.md` and submit with subject `#SDTask – Sunstone – [Name] – [A]`.
