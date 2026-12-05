# ADR-0005: Drive/Application State Machines and Real-Time WebSocket Updates

- **Status**: Accepted
- **Date**: 2026-12-05
- **Owner**: PlaceTrack Team

## Context
PlaceTrack requires strict server-side workflow enforcement for placement drives and student applications, plus status updates visible on clients without manual page refresh.

## Decision
1. **Explicit State Machines (`backend/src/services/stateMachine.ts`)**:
   - **Drive States**: `DRAFT -> PUBLISHED | ARCHIVED`; `PUBLISHED -> PAUSED | CLOSED | ARCHIVED`; `PAUSED -> PUBLISHED | CLOSED | ARCHIVED`; `CLOSED -> ARCHIVED`. Only `TPO` may transition drive states.
   - **Application States**:
     - `APPLIED -> UNDER_REVIEW | SHORTLISTED | REJECTED | WITHDRAWN`
     - `UNDER_REVIEW -> SHORTLISTED | INTERVIEW_SCHEDULED | REJECTED | WITHDRAWN`
     - `SHORTLISTED -> INTERVIEW_SCHEDULED | SELECTED | REJECTED | WITHDRAWN`
     - `INTERVIEW_SCHEDULED -> SELECTED | REJECTED | WITHDRAWN`
     - `SELECTED -> OFFERED | REJECTED`
     - `OFFERED -> (terminal)` / `REJECTED -> (terminal)` / `WITHDRAWN -> (terminal)`
   - **Role Constraints**: Only the owning `STUDENT` may move an eligible pre-selected application to `WITHDRAWN`. Only `TPO` or an assigned `RECRUITER` may perform review/shortlist/interview/select/reject/offer transitions.
2. **Real-Time Mechanism (API Gateway WebSocket API)**:
   - Use **API Gateway WebSocket API** (`$connect`, `$disconnect`, `$default`) with JWT authentication on `$connect` (via `Sec-WebSocket-Protocol` or `token` query fallback documented strictly for WebSocket handshakes since browser WebSockets cannot set custom `Authorization` headers; verified server-side via `JwtVerifier`).
   - Store active connections in DynamoDB (`WSCONN#<connId>` and `USER#<userId>` / `WSCONN#<connId>`) with a 2-hour TTL.
   - Publish targeted status updates via `ApiGatewayManagementApiClient` (`PostToConnectionCommand`) solely to the affected student and assigned recruiters/TPO—never broadcast globally. Automatically delete stale connections on `GoneException` (`410`).

## Alternatives Considered
1. **Short-interval polling**: Simpler, but true push via API Gateway WebSocket API is serverless, low-cost, and directly satisfies real-time UI updates without manual refresh.
2. **AWS AppSync**: Adds GraphQL/VTL/resolver complexity outside the REST `/api/v1` architecture.

## Consequences & Trade-offs
- **Pros**: True push notifications, strict tenant isolation, automatic stale socket cleanup.
- **Cons**: Browser WebSocket handshake passes token via `Sec-WebSocket-Protocol` subprotocol (`bearer.<jwt>`) rather than `Authorization` header; Lambda logs redact all token headers/queries.
