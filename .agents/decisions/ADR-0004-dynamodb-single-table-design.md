# ADR-0004: DynamoDB Single-Table Design and Access Patterns

- **Status**: Accepted
- **Date**: 2026-12-05
- **Owner**: PlaceTrack Team

## Context
PlaceTrack requires DynamoDB as the primary database with no user-facing table scans, strict uniqueness guarantees (one application per student per drive), immutable audit logs, efficient pagination across 1,000+ records, and dashboard aggregations.

## Decision
Use one DynamoDB table (`PlaceTrackTable`) with `PK` (String) and `SK` (String), `PAY_PER_REQUEST` billing, Point-in-Time Recovery enabled, TTL on `ttl` attribute (only for ephemeral records such as idempotency keys and WebSocket connections—never audit logs), and three sparse GSIs:
- `GSI1` (`GSI1PK`, `GSI1SK`): Email-to-user lookup (`EMAIL#<email>` / `USER#<userId>`), and published drives sorted by deadline (`DRIVES#<status>` / `<deadline>#<driveId>`).
- `GSI2` (`GSI2PK`, `GSI2SK`): Recruiter assigned drives (`RECRUITER#<recruiterId>` / `DRIVE#<driveId>`), and applications by status (`APPSTATUS#<status>` / `<updatedAt>#<appId>`).
- `GSI3` (`GSI3PK`, `GSI3SK`): Chronological audit stream (`AUDIT#ALL` / `<timestamp>#<eventId>`) and daily analytics queries.

Pagination cursors encode DynamoDB `LastEvaluatedKey` as opaque base64url strings signed with an HMAC or validated against expected key prefixes so internal schema keys are not trusted blindly from clients.

## Alternatives Considered
1. **Table-per-entity**: Rejected by specification (`09. DynamoDB single-table data model`).
2. **Unindexed Scan + FilterExpression**: Rejected for cost, latency, and compliance reasons.

## Consequences & Trade-offs
- **Pros**: Single table to monitor/back up, atomic `TransactWriteItems` across entities (e.g., application + uniqueness lock + audit + counter), predictable single-digit-ms queries.
- **Cons**: Requires careful key prefix design and documentation of every access pattern before adding features.
