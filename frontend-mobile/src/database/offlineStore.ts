import type {
  MobileApplication,
  NotificationItem,
  OutboxCommand,
  PlacementDrive,
  SyncState
} from '../types/domain';
import { CURRENT_SCHEMA_VERSION, MIGRATION_V1_STATEMENTS } from './schema';

export interface SqlExecutor {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<void>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
}

/**
 * Durable SQLite offline store partitioned strictly by `actorUserId`.
 */
export class OfflineStore {
  constructor(private readonly db: SqlExecutor) {}

  async migrate(): Promise<void> {
    for (const stmt of MIGRATION_V1_STATEMENTS) {
      await this.db.execAsync(stmt);
    }
    const existing = await this.db.getFirstAsync<{ version: number }>(
      'SELECT version FROM schema_migrations WHERE version = ?',
      [CURRENT_SCHEMA_VERSION]
    );
    if (!existing) {
      await this.db.runAsync(
        'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [CURRENT_SCHEMA_VERSION, new Date().toISOString()]
      );
    }
  }

  async saveDrives(actorUserId: string, drives: PlacementDrive[], syncedAt: string): Promise<void> {
    for (const drive of drives) {
      await this.db.runAsync(
        `INSERT OR REPLACE INTO cached_drives
         (actor_user_id, drive_id, payload_json, updated_at, synced_at)
         VALUES (?, ?, ?, ?, ?)`,
        [actorUserId, drive.driveId, JSON.stringify(drive), drive.updatedAt, syncedAt]
      );
    }
    await this.setLastSyncedAt(actorUserId, syncedAt);
  }

  async getCachedDrives(actorUserId: string): Promise<PlacementDrive[]> {
    const rows = await this.db.getAllAsync<{ payload_json: string }>(
      'SELECT payload_json FROM cached_drives WHERE actor_user_id = ? ORDER BY updated_at DESC',
      [actorUserId]
    );
    return rows.map((r) => JSON.parse(r.payload_json) as PlacementDrive);
  }

  async saveSyncedApplications(
    actorUserId: string,
    apps: MobileApplication[],
    syncedAt: string
  ): Promise<void> {
    for (const app of apps) {
      await this.db.runAsync(
        `INSERT OR REPLACE INTO cached_applications
         (actor_user_id, application_id, drive_id, status, local_sync_state, payload_json, updated_at, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          actorUserId,
          app.applicationId,
          app.driveId,
          app.status,
          app.localSyncState,
          JSON.stringify(app),
          app.updatedAt,
          syncedAt
        ]
      );
    }
    await this.setLastSyncedAt(actorUserId, syncedAt);
  }

  async upsertLocalApplication(actorUserId: string, app: MobileApplication): Promise<void> {
    await this.db.runAsync(
      `INSERT OR REPLACE INTO cached_applications
       (actor_user_id, application_id, drive_id, status, local_sync_state, payload_json, updated_at, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        actorUserId,
        app.applicationId,
        app.driveId,
        app.status,
        app.localSyncState,
        JSON.stringify(app),
        app.updatedAt,
        app.updatedAt
      ]
    );
  }

  async getCachedApplications(actorUserId: string): Promise<MobileApplication[]> {
    const rows = await this.db.getAllAsync<{ payload_json: string }>(
      'SELECT payload_json FROM cached_applications WHERE actor_user_id = ? ORDER BY updated_at DESC',
      [actorUserId]
    );
    return rows.map((r) => JSON.parse(r.payload_json) as MobileApplication);
  }

  async saveNotifications(
    actorUserId: string,
    items: NotificationItem[],
    syncedAt: string
  ): Promise<void> {
    for (const item of items) {
      await this.db.runAsync(
        `INSERT OR REPLACE INTO cached_notifications
         (actor_user_id, notification_id, payload_json, synced_at)
         VALUES (?, ?, ?, ?)`,
        [actorUserId, item.notificationId, JSON.stringify(item), syncedAt]
      );
    }
  }

  async getCachedNotifications(actorUserId: string): Promise<NotificationItem[]> {
    const rows = await this.db.getAllAsync<{ payload_json: string }>(
      'SELECT payload_json FROM cached_notifications WHERE actor_user_id = ?',
      [actorUserId]
    );
    return rows.map((r) => JSON.parse(r.payload_json) as NotificationItem);
  }

  async enqueueOutbox(cmd: OutboxCommand): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO outbox_queue
       (id, actor_user_id, entity_id, operation_type, endpoint, method, payload_json, idempotency_key, status, retry_count, next_retry_at, last_error, created_at, schema_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cmd.id,
        cmd.actorUserId,
        cmd.entityId,
        cmd.operationType,
        cmd.endpoint,
        cmd.method,
        cmd.payloadJson,
        cmd.idempotencyKey,
        cmd.status,
        cmd.retryCount,
        cmd.nextRetryAt,
        cmd.lastError,
        cmd.createdAt,
        cmd.schemaVersion
      ]
    );
  }

  async listOutbox(actorUserId: string): Promise<OutboxCommand[]> {
    const rows = await this.db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM outbox_queue WHERE actor_user_id = ? ORDER BY created_at ASC',
      [actorUserId]
    );
    return rows.map((r) => ({
      id: String(r.id),
      actorUserId: String(r.actor_user_id),
      entityId: String(r.entity_id),
      operationType: r.operation_type as OutboxCommand['operationType'],
      endpoint: String(r.endpoint),
      method: r.method as OutboxCommand['method'],
      payloadJson: String(r.payload_json),
      idempotencyKey: String(r.idempotency_key),
      status: r.status as SyncState,
      retryCount: Number(r.retry_count),
      nextRetryAt: Number(r.next_retry_at),
      lastError: r.last_error === null ? null : String(r.last_error),
      createdAt: String(r.created_at),
      schemaVersion: Number(r.schema_version)
    }));
  }

  async updateOutboxStatus(
    id: string,
    actorUserId: string,
    updates: {
      status: SyncState;
      retryCount: number;
      nextRetryAt: number;
      lastError: string | null;
    }
  ): Promise<void> {
    await this.db.runAsync(
      `UPDATE outbox_queue
       SET status = ?, retry_count = ?, next_retry_at = ?, last_error = ?
       WHERE id = ? AND actor_user_id = ?`,
      [
        updates.status,
        updates.retryCount,
        updates.nextRetryAt,
        updates.lastError,
        id,
        actorUserId
      ]
    );
  }

  async setLastSyncedAt(actorUserId: string, syncedAt: string): Promise<void> {
    await this.db.runAsync(
      'INSERT OR REPLACE INTO sync_meta (actor_user_id, last_synced_at) VALUES (?, ?)',
      [actorUserId, syncedAt]
    );
  }

  async getLastSyncedAt(actorUserId: string): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ last_synced_at: string }>(
      'SELECT last_synced_at FROM sync_meta WHERE actor_user_id = ?',
      [actorUserId]
    );
    return row?.last_synced_at ?? null;
  }

  /**
   * Safely removes user-scoped cached records and pending outbox commands on logout/account switch.
   */
  async clearUserPartition(actorUserId: string): Promise<void> {
    await this.db.runAsync('DELETE FROM cached_drives WHERE actor_user_id = ?', [actorUserId]);
    await this.db.runAsync('DELETE FROM cached_applications WHERE actor_user_id = ?', [actorUserId]);
    await this.db.runAsync('DELETE FROM cached_notifications WHERE actor_user_id = ?', [actorUserId]);
    await this.db.runAsync('DELETE FROM outbox_queue WHERE actor_user_id = ?', [actorUserId]);
    await this.db.runAsync('DELETE FROM sync_meta WHERE actor_user_id = ?', [actorUserId]);
  }
}
