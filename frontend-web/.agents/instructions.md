# PlaceTrack Web Frontend — AI Agent Instructions (Next.js App Router)

> **Canonical Rules**: Always read and obey `../../instructions.md` first.

## 1. Tech Stack
- **Framework**: Next.js App Router (`15.5.15+` or `16.2+` for AWS Amplify Hosting compatibility) with React & TypeScript (`strict: true`).
- **Styling**: Tailwind CSS + accessible UI primitives (clean, responsive mobile/tablet/desktop).
- **State & Forms**: TanStack Query for server cache/invalidation; React Hook Form + Zod for form validation.
- **Auth**: Official AWS Cognito / Amplify Auth client SDK (Email OTP via `USER_AUTH` / `SignUp` + `ConfirmSignUp`).
- **Charts & Testing**: Recharts for TPO analytics; Vitest + React Testing Library for unit/component tests; Playwright for E2E.

## 2. Folder Architecture (`frontend-web/src/`)
- `src/app/` — App Router routes, layouts, `loading.tsx`, `error.tsx` (keep route files thin).
- `src/features/` — Domain modules: `auth`, `drives`, `applications`, `interviews`, `dashboard`, `notifications`, `documents`, `payments`.
- `src/components/ui/` — Reusable accessible primitives (buttons, modals, skeletons, empty/error states).
- `src/lib/` — `api/` (typed fetch client + WebSocket client), `auth/`, `config/` (validated public env vars), `validation/`.
- `src/hooks/` — Shared client hooks.
- `src/types/` — Shared TypeScript contracts.

## 3. Coding & Security Rules
- **Server Components by default**: Add `'use client'` only for interactive components (forms, queries, WebSocket listeners, charts).
- **No Secrets in Browser**: Only `NEXT_PUBLIC_*` public config (API URL, Cognito User Pool ID, App Client ID, Region) may reach client bundles.
- **XSS Prevention**: Never use `dangerouslySetInnerHTML` for user-supplied data.
- **UI Guards Are UX Only**: Backend Lambda enforces all authorization; frontend role redirects are solely for navigation clarity.
- **Performance & A11y**: Semantic HTML, explicit `<label>`s, keyboard focus rings, loading skeletons, confirmation dialogs for destructive actions. Target <2s load and Lighthouse >85.
