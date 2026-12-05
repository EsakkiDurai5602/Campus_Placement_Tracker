# ADR-0006: Dashboard Pre-Aggregated Counters and 1,000-Record Seed Strategy

- **Status**: Accepted
- **Date**: 2026-12-05
- **Owner**: PlaceTrack Team

## Context
The TPO dashboard requires daily counts (drives created per day, applications submitted per day) and status-wise application counts across at least 1,000 records without scanning the DynamoDB table on every dashboard request.

## Decision
1. **Materialized Counter Items**:
   - Status totals item: `PK = STATS#SUMMARY`, `SK = APPLICATIONS` holding atomic numeric counters per application status (`APPLIED`, `UNDER_REVIEW`, `SHORTLISTED`, `INTERVIEW_SCHEDULED`, `SELECTED`, `OFFERED`, `REJECTED`, `WITHDRAWN`) plus `totalDrives` and `publishedDrives`.
   - Daily counter items: `PK = STATS#DAILY`, `SK = <YYYY-MM-DD>` holding `drivesCreated` and `applicationsSubmitted` for efficient range `Query` (`BETWEEN start AND end`) on `GET /api/v1/dashboard/daily`.
   - Counters update transactionally or atomically (`ADD`) on drive creation, application creation, and status transitions (decrementing old status, incrementing new status).
2. **Search, Filter & Pagination Strategy**:
   - Drives list queries `GSI1` (`DRIVES#<status>`) sorted by deadline (`GSI1SK`) with opaque signed cursors and allowlisted query filters (`companyPrefix`, `department`, `minPackage`) using `FilterExpression` on bounded index partitions rather than full-table scans.
   - Note limitation honestly: DynamoDB supports prefix (`begins_with`) and equality filters, not arbitrary full-text search without an external search engine (OpenSearch).
3. **1,000+ Record Deterministic Seed**:
   - Seed generator (`backend/src/scripts/seedSyntheticData.ts`) creates 50 drives + 100 synthetic students + 950 synthetic applications (1,100+ domain items) tagged `isSynthetic: true`, requiring explicit `--env dev --confirm` and strictly refusing `prod`. Cleanup deletes only items with `isSynthetic === true`.

## Alternatives Considered
1. **Scan + group in Lambda on each request**: Violates DynamoDB single-table best practices and degrades above 1,000+ records.
2. **Amazon OpenSearch**: Adds fixed hourly cost inappropriate for a student serverless budget.
