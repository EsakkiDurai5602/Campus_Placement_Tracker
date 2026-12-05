export const CURRENT_SCHEMA_VERSION = 1;

export const MIGRATION_V1_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY NOT NULL,
    applied_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS cached_drives (
    actor_user_id TEXT NOT NULL,
    drive_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    synced_at TEXT NOT NULL,
    PRIMARY KEY (actor_user_id, drive_id)
  );`,
  `CREATE TABLE IF NOT EXISTS cached_applications (
    actor_user_id TEXT NOT NULL,
    application_id TEXT NOT NULL,
    drive_id TEXT NOT NULL,
    status TEXT NOT NULL,
    local_sync_state TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    synced_at TEXT NOT NULL,
    PRIMARY KEY (actor_user_id, application_id)
  );`,
  `CREATE TABLE IF NOT EXISTS cached_notifications (
    actor_user_id TEXT NOT NULL,
    notification_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    synced_at TEXT NOT NULL,
    PRIMARY KEY (actor_user_id, notification_id)
  );`,
  `CREATE TABLE IF NOT EXISTS outbox_queue (
    id TEXT PRIMARY KEY NOT NULL,
    actor_user_id TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    operation_type TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    method TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    status TEXT NOT NULL,
    retry_count INTEGER NOT NULL DEFAULT 0,
    next_retry_at INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL,
    schema_version INTEGER NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_outbox_actor_status
    ON outbox_queue (actor_user_id, status, created_at);`,
  `CREATE TABLE IF NOT EXISTS sync_meta (
    actor_user_id TEXT PRIMARY KEY NOT NULL,
    last_synced_at TEXT NOT NULL
  );`
];
