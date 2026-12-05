# Milestone 5 — Next.js App Router Web Frontend (2026-12-05)

## Summary
Built the responsive, accessible Next.js App Router (`15.5.15+`, TypeScript strict, Tailwind CSS, TanStack Query, React Hook Form + Zod, Recharts) web frontend in `/frontend-web`, wired to Cognito Email OTP, `/api/v1/*`, API Gateway WebSockets for live updates without manual refresh, Multer 5 MB document uploads, Razorpay test-mode simulation UI, Playwright E2E smoke spec, Vitest + Testing Library unit tests, and AWS Amplify monorepo `amplify.yml`.

## Key Files Added
- Config: `frontend-web/package.json`, `tsconfig.json`, `next.config.ts` (CSP + HSTS + security headers), `postcss.config.mjs`, `vitest.config.ts`, `playwright.config.ts`, `.env.example`, root `amplify.yml`
- Core & Auth: `src/app/api/auth/session/route.ts` (httpOnly `SameSite=Lax` cookies + CSRF header check), `src/features/auth/AuthContext.tsx`, `src/lib/api/client.ts`, `src/lib/api/wsClient.ts`
- Role Screens: `src/app/page.tsx`, `login/page.tsx`, `signup/page.tsx`, `student/page.tsx`, `student/drives/[driveId]/page.tsx`, `student/applications/page.tsx`, `student/payments/page.tsx`, `recruiter/page.tsx`, `tpo/page.tsx`, `tpo/drives/page.tsx`, `tpo/audit/page.tsx`, `notifications/page.tsx`
- Feature Modules: `src/features/documents/DocumentUploader.tsx`, `src/features/payments/RazorpayTestPanel.tsx`, `src/features/dashboard/TpoCharts.tsx`
- Tests: `frontend-web/tests/forms.test.ts`, `frontend-web/tests/components.test.tsx`, `frontend-web/e2e/placetrack.spec.ts`

## Viva Preparation Q&A
1. **How does the web app update application statuses without manual refresh?**
   `AuthContext` establishes a persistent `WebSocket` connection (`connectRealtimeSocket`) passing the Cognito token via `Sec-WebSocket-Protocol` (`bearer.<jwt>`). On `APPLICATION_STATUS_CHANGED`, `INTERVIEW_SCHEDULED`, or `OFFER_ISSUED` events, TanStack Query invalidates `['applications']`, `['notifications']`, `['drives']`, and `['dashboard']` automatically.
2. **Why aren't Cognito tokens stored in `localStorage`?**
   `localStorage` is readable by any script if an XSS vulnerability occurred. Tokens are stored in `httpOnly`, `SameSite=Lax` cookies via `/api/auth/session` (protected by `X-Requested-With: PlaceTrack` on mutations) and held only in React memory state while active.
3. **Are frontend `RoleGuard` components a security boundary?**
   No. `RoleGuard` is strictly for UX navigation clarity; every API endpoint enforces JWT verification and RBAC inside AWS Lambda.
