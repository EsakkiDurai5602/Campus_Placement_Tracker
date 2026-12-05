# Milestone 3 — Placement Drives, Applications State Machine, Real-Time WebSocket, Notifications, Dashboard & 1,000-Record Seed (2026-12-05)

## Summary
Built the core placement workflow backend using TDD, added API Gateway WebSocket real-time updates, decoupled SES email + DynamoDB notifications, materialized TPO dashboard counters, and a deterministic 1,100-record synthetic seed & cleanup utility.

## Key Files Added / Updated
- ADRs: `ADR-0005-state-machines-and-realtime-websocket.md`, `ADR-0006-dashboard-counters-and-seed-dataset.md`
- State Machine & Validation: `backend/src/services/stateMachine.ts`, `backend/src/validation/driveSchemas.ts`
- Repositories: `driveRepository.ts`, `applicationRepository.ts`, `notificationRepository.ts`, `wsConnectionRepository.ts`, `dashboardRepository.ts`
- Services: `notificationService.ts`, `realtimeService.ts`
- Lambda Handlers: `drives.ts`, `applications.ts`, `notifications.ts`, `dashboard.ts`, `websocket.ts`
- Seed & Cleanup: `backend/src/scripts/seedSyntheticData.ts`
- Infrastructure: `infra/sam_template_prod.json` (added `PlaceTrackWebSocketApi`, WebSocket routes/integrations/stage, and `DrivesFunction`, `ApplicationsFunction`, `NotificationsFunction`, `DashboardFunction`, `WebsocketFunction`)
- Tests: `stateMachine.test.ts`, `driveServiceAndHandler.test.ts`, `applicationAndInterview.test.ts`, `notificationsAndWebsocket.test.ts`, `dashboardAndSeed.test.ts`, `repositoriesM3.test.ts`, `notificationsDashboardHandlers.test.ts`

## Known Gaps / Next Milestone
- Private S3 document uploads (Multer 5 MB memory-storage proxy + pre-signed URLs) and Razorpay test-mode payment simulation will be built in Milestone 4.

## Viva Preparation Q&A
1. **How does PlaceTrack guarantee a student cannot apply twice to the same drive under concurrent requests?**
   `ApplicationRepository.createApplication` uses a DynamoDB `TransactWriteCommand` that inserts a deterministic lock item (`PK = LOCK#DRIVE#<driveId>#STUDENT#<studentId>`) with `ConditionExpression: attribute_not_exists(PK)`. Concurrent requests fail the transaction with `TransactionCanceledException`, which maps cleanly to `409 Conflict`.
2. **Why does the TPO dashboard avoid scanning DynamoDB?**
   Dashboard counters (`STATS#SUMMARY` and `STATS#DAILY#<YYYY-MM-DD>`) are updated atomically on mutations via `ADD`, so `/dashboard/summary` uses one `GetItem` and `/dashboard/daily` uses one bounded `Query` (`BETWEEN`).
3. **How do status changes appear without manual refresh?**
   Clients open an authenticated API Gateway WebSocket connection (`$connect` verifies the Cognito JWT). When an application status, interview round, or offer changes, `RealtimeService` looks up only the authorized recipients' connection IDs and sends the event via `ApiGatewayManagementApiClient`, cleaning up stale `GoneException` sockets.
4. **Why shouldn't SES email failures roll back an application submission?**
   In AWS SES Sandbox mode or transient network issues, an unverified recipient can throw `MessageRejected`. `NotificationService` saves the persistent DynamoDB in-app notification first and catches SES errors separately so the primary business transaction succeeds.
5. **How does the 1,000-record seed script protect production data?**
   `seedSyntheticData` and `cleanupSyntheticData` explicitly reject `environment === 'prod'`, require `confirm: true`, and mark every generated entity with `isSynthetic: true` so cleanup removes only synthetic records.
