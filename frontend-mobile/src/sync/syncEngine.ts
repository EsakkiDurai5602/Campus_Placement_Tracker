import type { OfflineStore } from '../database/offlineStore';
import { MobileApiError, mobileApiRequest } from '../services/apiClient';
import type { MobileApplication, OutboxCommand, PlacementDrive } from '../types/domain';

function makeUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `pt-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function computeBackoffMs(retryCount: number, randomFn: () => number = Math.random): number {
  const base = Math.min(60_000, 1000 * Math.pow(2, retryCount));
  const jitter = Math.floor(randomFn() * 500);
  return base + jitter;
}

/**
 * Queues a provisional student application offline when cached drive metadata permits it.
 * Marks the local record strictly as `PENDING_SYNC` until backend confirms.
 */
export async function queueOfflineApplication(options: {
  actorUserId: string;
  drive: PlacementDrive;
  coverNote?: string;
  resumeDocId?: string;
  store: OfflineStore;
  nowMs?: number;
}): Promise<OutboxCommand> {
  const nowMs = options.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (options.drive.status !== 'PUBLISHED') {
    throw new Error('Cannot apply offline to an unpublished or closed drive.');
  }
  if (nowMs < Date.parse(options.drive.openAt) || nowMs > Date.parse(options.drive.closeAt)) {
    throw new Error('Cached drive deadline has closed.');
  }

  const localAppId = `local-${makeUuid()}`;
  const idempotencyKey = makeUuid();

  const localApp: MobileApplication = {
    applicationId: localAppId,
    driveId: options.drive.driveId,
    studentId: options.actorUserId,
    companyName: options.drive.companyName,
    roleTitle: options.drive.roleTitle,
    status: 'PENDING_SYNC',
    localSyncState: 'PENDING_SYNC',
    ...(options.resumeDocId ? { resumeDocId: options.resumeDocId } : {}),
    ...(options.coverNote ? { coverNote: options.coverNote } : {}),
    createdAt: nowIso,
    updatedAt: nowIso
  };
  await options.store.upsertLocalApplication(options.actorUserId, localApp);

  const payloadBody = {
    ...(options.resumeDocId ? { resumeDocId: options.resumeDocId } : {}),
    ...(options.coverNote ? { coverNote: options.coverNote } : {})
  };

  const cmd: OutboxCommand = {
    id: makeUuid(),
    actorUserId: options.actorUserId,
    entityId: localAppId,
    operationType: 'CREATE_APPLICATION',
    endpoint: `/drives/${options.drive.driveId}/applications`,
    method: 'POST',
    payloadJson: JSON.stringify(payloadBody),
    idempotencyKey,
    status: 'PENDING_SYNC',
    retryCount: 0,
    nextRetryAt: 0,
    lastError: null,
    createdAt: nowIso,
    schemaVersion: 1
  };
  await options.store.enqueueOutbox(cmd);
  return cmd;
}

export interface SyncRunSummary {
  synced: number;
  retryable: number;
  conflicts: number;
  rejected: number;
}

export type SyncTransportFn = (
  cmd: OutboxCommand,
  idToken: string
) => Promise<Record<string, unknown>>;

export const defaultSyncTransport: SyncTransportFn = async (cmd, idToken) => {
  const res = await mobileApiRequest<Record<string, unknown>>(cmd.endpoint, {
    method: cmd.method,
    token: idToken,
    headers: { 'Idempotency-Key': cmd.idempotencyKey },
    body: JSON.parse(cmd.payloadJson)
  });
  return res.data;
};

/**
 * Processes pending and retryable outbox items deterministically for `actorUserId` only.
 */
export async function syncOutboxForUser(options: {
  actorUserId: string;
  idToken: string;
  store: OfflineStore;
  transport?: SyncTransportFn;
  nowMs?: number;
  randomFn?: () => number;
}): Promise<SyncRunSummary> {
  const nowMs = options.nowMs ?? Date.now();
  const transport = options.transport ?? defaultSyncTransport;
  const commands = await options.store.listOutbox(options.actorUserId);

  const summary: SyncRunSummary = {
    synced: 0,
    retryable: 0,
    conflicts: 0,
    rejected: 0
  };

  for (const cmd of commands) {
    // Enforce account isolation: never sync another user's queued command
    if (cmd.actorUserId !== options.actorUserId) {
      continue;
    }
    if (cmd.status === 'SYNCED' || cmd.status === 'CONFLICT' || cmd.status === 'REJECTED') {
      continue;
    }
    if (cmd.status === 'RETRYABLE' && cmd.nextRetryAt > nowMs) {
      continue;
    }

    try {
      const serverData = await transport(cmd, options.idToken);
      await options.store.updateOutboxStatus(cmd.id, options.actorUserId, {
        status: 'SYNCED',
        retryCount: cmd.retryCount,
        nextRetryAt: 0,
        lastError: null
      });

      if (cmd.operationType === 'CREATE_APPLICATION') {
        const existingLocal = (await options.store.getCachedApplications(options.actorUserId)).find(
          (a) => a.applicationId === cmd.entityId
        );
        const syncedApp: MobileApplication = {
          applicationId: String(serverData.applicationId ?? cmd.entityId),
          driveId: String(serverData.driveId ?? existingLocal?.driveId ?? ''),
          studentId: options.actorUserId,
          ...(serverData.companyName || existingLocal?.companyName
            ? { companyName: String(serverData.companyName ?? existingLocal?.companyName) }
            : {}),
          ...(serverData.roleTitle || existingLocal?.roleTitle
            ? { roleTitle: String(serverData.roleTitle ?? existingLocal?.roleTitle) }
            : {}),
          status: (serverData.status as MobileApplication['status']) ?? 'APPLIED',
          localSyncState: 'SYNCED',
          createdAt: String(serverData.createdAt ?? cmd.createdAt),
          updatedAt: String(serverData.updatedAt ?? new Date(nowMs).toISOString())
        };
        await options.store.upsertLocalApplication(options.actorUserId, syncedApp);
      }

      summary.synced += 1;
    } catch (err) {
      const statusCode = err instanceof MobileApiError ? err.statusCode : 0;
      const message = err instanceof Error ? err.message : 'Network error';

      if (statusCode === 409) {
        await options.store.updateOutboxStatus(cmd.id, options.actorUserId, {
          status: 'CONFLICT',
          retryCount: cmd.retryCount,
          nextRetryAt: 0,
          lastError: message
        });
        summary.conflicts += 1;
      } else if (
        statusCode === 400 ||
        statusCode === 401 ||
        statusCode === 403 ||
        statusCode === 422
      ) {
        await options.store.updateOutboxStatus(cmd.id, options.actorUserId, {
          status: 'REJECTED',
          retryCount: cmd.retryCount,
          nextRetryAt: 0,
          lastError: message
        });
        summary.rejected += 1;
      } else {
        const nextRetryCount = cmd.retryCount + 1;
        const backoff = computeBackoffMs(cmd.retryCount, options.randomFn);
        await options.store.updateOutboxStatus(cmd.id, options.actorUserId, {
          status: 'RETRYABLE',
          retryCount: nextRetryCount,
          nextRetryAt: nowMs + backoff,
          lastError: message
        });
        summary.retryable += 1;
      }
    }
  }

  return summary;
}
