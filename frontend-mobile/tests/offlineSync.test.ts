import { describe, expect, it, vi } from 'vitest';
import { OfflineStore, type SqlExecutor } from '../src/database/offlineStore';
import { MobileApiError } from '../src/services/apiClient';
import { queueOfflineApplication, syncOutboxForUser } from '../src/sync/syncEngine';
import type { PlacementDrive } from '../src/types/domain';

/**
 * Lightweight in-memory SqlExecutor simulating our SQLite schema tables for deterministic tests.
 */
function createMemorySqlExecutor(): SqlExecutor {
  const drives = new Map<string, Record<string, unknown>>();
  const apps = new Map<string, Record<string, unknown>>();
  const notifs = new Map<string, Record<string, unknown>>();
  const outbox = new Map<string, Record<string, unknown>>();
  const syncMeta = new Map<string, { last_synced_at: string }>();
  const migrations = new Set<number>();

  return {
    async execAsync() {},
    async runAsync(sql: string, params: unknown[] = []) {
      if (sql.includes('INSERT INTO schema_migrations')) {
        migrations.add(Number(params[0]));
      } else if (sql.includes('INSERT OR REPLACE INTO cached_drives')) {
        drives.set(`${params[0]}:${params[1]}`, {
          actor_user_id: params[0],
          drive_id: params[1],
          payload_json: params[2],
          updated_at: params[3],
          synced_at: params[4]
        });
      } else if (sql.includes('INSERT OR REPLACE INTO cached_applications')) {
        apps.set(`${params[0]}:${params[1]}`, {
          actor_user_id: params[0],
          application_id: params[1],
          drive_id: params[2],
          status: params[3],
          local_sync_state: params[4],
          payload_json: params[5],
          updated_at: params[6],
          synced_at: params[7]
        });
      } else if (sql.includes('INSERT OR REPLACE INTO cached_notifications')) {
        notifs.set(`${params[0]}:${params[1]}`, {
          actor_user_id: params[0],
          notification_id: params[1],
          payload_json: params[2]
        });
      } else if (sql.includes('INSERT INTO outbox_queue')) {
        outbox.set(String(params[0]), {
          id: params[0],
          actor_user_id: params[1],
          entity_id: params[2],
          operation_type: params[3],
          endpoint: params[4],
          method: params[5],
          payload_json: params[6],
          idempotency_key: params[7],
          status: params[8],
          retry_count: params[9],
          next_retry_at: params[10],
          last_error: params[11],
          created_at: params[12],
          schema_version: params[13]
        });
      } else if (sql.includes('UPDATE outbox_queue')) {
        const existing = outbox.get(String(params[4]));
        if (existing && existing.actor_user_id === params[5]) {
          existing.status = params[0];
          existing.retry_count = params[1];
          existing.next_retry_at = params[2];
          existing.last_error = params[3];
        }
      } else if (sql.includes('INSERT OR REPLACE INTO sync_meta')) {
        syncMeta.set(String(params[0]), { last_synced_at: String(params[1]) });
      } else if (sql.includes('DELETE FROM cached_drives')) {
        for (const [k, v] of drives) if (v.actor_user_id === params[0]) drives.delete(k);
      } else if (sql.includes('DELETE FROM cached_applications')) {
        for (const [k, v] of apps) if (v.actor_user_id === params[0]) apps.delete(k);
      } else if (sql.includes('DELETE FROM cached_notifications')) {
        for (const [k, v] of notifs) if (v.actor_user_id === params[0]) notifs.delete(k);
      } else if (sql.includes('DELETE FROM outbox_queue')) {
        for (const [k, v] of outbox) if (v.actor_user_id === params[0]) outbox.delete(k);
      } else if (sql.includes('DELETE FROM sync_meta')) {
        syncMeta.delete(String(params[0]));
      }
    },
    async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const actor = String(params[0]);
      if (sql.includes('FROM cached_drives')) {
        return Array.from(drives.values()).filter((r) => r.actor_user_id === actor) as T[];
      }
      if (sql.includes('FROM cached_applications')) {
        return Array.from(apps.values()).filter((r) => r.actor_user_id === actor) as T[];
      }
      if (sql.includes('FROM cached_notifications')) {
        return Array.from(notifs.values()).filter((r) => r.actor_user_id === actor) as T[];
      }
      if (sql.includes('FROM outbox_queue')) {
        return Array.from(outbox.values())
          .filter((r) => r.actor_user_id === actor)
          .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) as T[];
      }
      return [];
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      if (sql.includes('FROM schema_migrations')) {
        return migrations.has(Number(params[0])) ? ({ version: Number(params[0]) } as T) : null;
      }
      if (sql.includes('FROM sync_meta')) {
        return (syncMeta.get(String(params[0])) as T | undefined) ?? null;
      }
      return null;
    }
  };
}

const openDrive: PlacementDrive = {
  driveId: 'drv-1',
  companyName: 'Acme Robotics',
  roleTitle: 'Software Engineer',
  description: 'Cloud role',
  eligibility: { minCgpa: 7.0, allowedDepartments: ['CSE'] },
  locations: ['Bengaluru'],
  openAt: '2026-01-01T00:00:00.000Z',
  closeAt: '2027-12-31T23:59:59.000Z',
  status: 'PUBLISHED',
  updatedAt: '2026-12-05T00:00:00.000Z'
};

describe('Mobile SQLite Offline Cache & Deterministic Outbox Sync', () => {
  it('caches drives offline, queues PENDING_SYNC applications, and transitions to SYNCED on server confirmation', async () => {
    const store = new OfflineStore(createMemorySqlExecutor());
    await store.migrate();
    await store.saveDrives('stu-1', [openDrive], '2026-12-05T10:00:00.000Z');

    expect(await store.getCachedDrives('stu-1')).toHaveLength(1);
    expect(await store.getLastSyncedAt('stu-1')).toBe('2026-12-05T10:00:00.000Z');

    const cmd = await queueOfflineApplication({
      actorUserId: 'stu-1',
      drive: openDrive,
      coverNote: 'Applied offline',
      resumeDocId: 'doc-offline-1',
      store,
      nowMs: Date.parse('2026-12-05T11:00:00.000Z')
    });
    expect(cmd.status).toBe('PENDING_SYNC');
    expect(cmd.idempotencyKey.length).toBeGreaterThan(8);
    expect(JSON.parse(cmd.payloadJson)).toEqual({
      resumeDocId: 'doc-offline-1',
      coverNote: 'Applied offline'
    });

    const localApps = await store.getCachedApplications('stu-1');
    expect(localApps[0]?.localSyncState).toBe('PENDING_SYNC');
    expect(localApps[0]?.resumeDocId).toBe('doc-offline-1');

    const transport = vi.fn().mockResolvedValueOnce({
      applicationId: 'app-server-1',
      driveId: 'drv-1',
      status: 'APPLIED',
      createdAt: '2026-12-05T11:05:00.000Z',
      updatedAt: '2026-12-05T11:05:00.000Z'
    });

    const summary = await syncOutboxForUser({
      actorUserId: 'stu-1',
      idToken: 'tok-1',
      store,
      transport
    });
    expect(summary).toEqual({ synced: 1, retryable: 0, conflicts: 0, rejected: 0 });
    expect((await store.listOutbox('stu-1'))[0]?.status).toBe('SYNCED');
  });

  it('handles RETRYABLE with backoff, CONFLICT (409), REJECTED (403/400), and isolates accounts on logout', async () => {
    const store = new OfflineStore(createMemorySqlExecutor());
    await store.migrate();

    await queueOfflineApplication({
      actorUserId: 'stu-1',
      drive: openDrive,
      store,
      nowMs: Date.parse('2026-12-05T10:00:00.000Z')
    });

    // Transient 503 -> RETRYABLE
    const s1 = await syncOutboxForUser({
      actorUserId: 'stu-1',
      idToken: 'tok-1',
      store,
      nowMs: 10_000,
      randomFn: () => 0,
      transport: vi.fn().mockRejectedValueOnce(new MobileApiError('UNAVAILABLE', 'Timeout', 503))
    });
    expect(s1.retryable).toBe(1);
    expect((await store.listOutbox('stu-1'))[0]?.nextRetryAt).toBe(11_000);

    // Backoff window respected (nowMs 10500 < 11000 -> skipped)
    const skipped = await syncOutboxForUser({
      actorUserId: 'stu-1',
      idToken: 'tok-1',
      store,
      nowMs: 10_500,
      transport: vi.fn()
    });
    expect(skipped).toEqual({ synced: 0, retryable: 0, conflicts: 0, rejected: 0 });

    // After backoff -> 409 Conflict marks CONFLICT terminally
    const s2 = await syncOutboxForUser({
      actorUserId: 'stu-1',
      idToken: 'tok-1',
      store,
      nowMs: 12_000,
      transport: vi
        .fn()
        .mockRejectedValueOnce(new MobileApiError('CONFLICT', 'Duplicate application', 409))
    });
    expect(s2.conflicts).toBe(1);
    expect((await store.listOutbox('stu-1'))[0]?.status).toBe('CONFLICT');

    // Account isolation: stu-2 cannot see or drain stu-1's outbox
    expect(await store.listOutbox('stu-2')).toHaveLength(0);

    // Clear stu-1 partition on logout
    await store.clearUserPartition('stu-1');
    expect(await store.listOutbox('stu-1')).toHaveLength(0);
    expect(await store.getCachedDrives('stu-1')).toHaveLength(0);

    // Permanent 400 validation failure -> REJECTED
    await queueOfflineApplication({
      actorUserId: 'stu-2',
      drive: openDrive,
      store,
      nowMs: Date.parse('2026-12-05T10:00:00.000Z')
    });
    const s3 = await syncOutboxForUser({
      actorUserId: 'stu-2',
      idToken: 'tok-2',
      store,
      transport: vi
        .fn()
        .mockRejectedValueOnce(new MobileApiError('BAD_REQUEST', 'CGPA below minimum', 400))
    });
    expect(s3.rejected).toBe(1);
    expect((await store.listOutbox('stu-2'))[0]?.status).toBe('REJECTED');
  });
});
