if (!process.env.CURSOR_SIGNING_SALT) {
  process.env.CURSOR_SIGNING_SALT = 'vitest-cursor-salt-for-unit-tests-only';
}
if (!process.env.ALLOWED_WEB_ORIGINS) {
  process.env.ALLOWED_WEB_ORIGINS = 'http://localhost:3000';
}
if (!process.env.SES_SENDER_EMAIL) {
  process.env.SES_SENDER_EMAIL = 'noreply@example.com';
}
if (!process.env.DOCUMENTS_BUCKET_NAME) {
  process.env.DOCUMENTS_BUCKET_NAME = 'placetrack-test-documents';
}
