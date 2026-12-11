import { describe, expect, it, vi } from 'vitest';
import {
  buildSyntheticDataset,
  seedSyntheticData,
  cleanupSyntheticData
} from '../src/scripts/seedSyntheticData.js';
import { BatchWriteCommand, PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { BadRequestError } from '../src/shared/errors.js';

describe('Dashboard Analytics & 1,000+ Record Seed Generator', () => {
  it('deterministically generates >= 1,000 synthetic records (drives + students + applications)', () => {
    const dataset = buildSyntheticDataset({
      drivesCount: 50,
      studentsCount: 100,
      applicationsCount: 950
    });

    expect(dataset.drives).toHaveLength(50);
    expect(dataset.students).toHaveLength(100);
    expect(dataset.applications).toHaveLength(950);
    expect(dataset.drives.length + dataset.students.length + dataset.applications.length).toBe(1100);
    expect(dataset.drives.every((d) => d.isSynthetic === true)).toBe(true);
    expect(dataset.applications.every((a) => a.isSynthetic === true)).toBe(true);

    // Deterministic across runs
    const dataset2 = buildSyntheticDataset({ drivesCount: 50, studentsCount: 100, applicationsCount: 950 });
    expect(dataset.drives[0]?.driveId).toBe(dataset2.drives[0]?.driveId);
    expect(dataset.applications[0]?.applicationId).toBe(dataset2.applications[0]?.applicationId);
  });

  it('refuses seeding prod or running without explicit confirmation', async () => {
    const docClient = { send: vi.fn() };
    await expect(
      seedSyntheticData({
        docClient: docClient as never,
        tableName: 'placetrack-prod-data',
        environment: 'prod',
        confirm: true
      })
    ).rejects.toThrow(BadRequestError);

    await expect(
      seedSyntheticData({
        docClient: docClient as never,
        tableName: 'placetrack-dev-data',
        environment: 'dev',
        confirm: false
      })
    ).rejects.toThrow(BadRequestError);

    expect(docClient.send).not.toHaveBeenCalled();
  });

  it('cleans marked synthetic data and orphan applications tied to removed synthetic drives', async () => {
    const docClient = {
      send: vi
        .fn()
        .mockResolvedValue({ UnprocessedItems: {} })
    };
    const res = await seedSyntheticData({
      docClient: docClient as never,
      tableName: 'placetrack-dev-data',
      environment: 'dev',
      confirm: true,
      counts: { drivesCount: 10, studentsCount: 10, applicationsCount: 30 }
    });
    expect(res.totalItemsWritten).toBeGreaterThan(50);
    expect(docClient.send).toHaveBeenCalled();

    const tableItems = [
      {
        PK: 'DRIVE#syn-1',
        SK: 'META',
        driveId: 'syn-1',
        entityRecordType: 'PLACEMENT_DRIVE',
        isSynthetic: true,
        status: 'PUBLISHED',
        createdAt: '2026-12-10T00:00:00.000Z'
      },
      { PK: 'USER#syn-1', SK: 'PROFILE', entityRecordType: 'USER_PROFILE', isSynthetic: true },
      {
        PK: 'DRIVE#real-1',
        SK: 'META',
        driveId: 'real-1',
        entityRecordType: 'PLACEMENT_DRIVE',
        isSynthetic: false,
        status: 'PUBLISHED',
        createdAt: '2026-12-10T00:00:00.000Z'
      },
      {
        PK: 'APPLICATION#app-1',
        SK: 'META',
        applicationId: 'app-1',
        driveId: 'real-1',
        entityRecordType: 'APPLICATION',
        isSynthetic: false,
        status: 'APPLIED',
        createdAt: '2026-12-10T00:01:00.000Z'
      },
      {
        PK: 'APPLICATION#orphan-app',
        SK: 'META',
        applicationId: 'orphan-app',
        driveId: 'syn-drv-0001',
        entityRecordType: 'APPLICATION',
        isSynthetic: false,
        status: 'APPLIED',
        createdAt: '2026-12-10T00:02:00.000Z'
      },
      {
        PK: 'DRIVE#syn-drv-0001',
        SK: 'APPLICATION#orphan-app',
        applicationId: 'orphan-app',
        entityRecordType: 'DRIVE_APPLICATION_INDEX',
        isSynthetic: false
      },
      {
        PK: 'USER#stu-1',
        SK: 'APPLICATION#2026-12-10T00:02:00.000Z#orphan-app',
        applicationId: 'orphan-app',
        entityRecordType: 'STUDENT_APPLICATION_INDEX',
        isSynthetic: false
      },
      {
        PK: 'LOCK#DRIVE#syn-drv-0001#STUDENT#stu-1',
        SK: 'APPLICATION',
        applicationId: 'orphan-app',
        entityRecordType: 'APPLICATION_LOCK',
        isSynthetic: false
      },
      {
        PK: 'USER#stu-1',
        SK: 'NOTIFICATION#2026-12-10T00:03:00.000Z#notif-1',
        entityId: 'orphan-app',
        entityRecordType: 'NOTIFICATION',
        isSynthetic: false
      }
    ];
    let tableScanPage = 0;
    let batchWriteCalls = 0;
    const cleanupClient = {
      send: vi.fn(
        async (command: ScanCommand | BatchWriteCommand | PutCommand) => {
          if (command instanceof ScanCommand) {
            if (command.input.ExpressionAttributeValues?.[':pk'] === 'STATS#DAILY') {
              return { Items: [{ PK: 'STATS#DAILY', SK: '2026-11-10' }] };
            }
            const start = tableScanPage++ % 2 === 0 ? 0 : 5;
            const pageItems = tableItems.slice(start, start + 5);
            return start === 0
              ? { Items: pageItems, LastEvaluatedKey: { PK: 'SCAN', SK: 'PAGE#1' } }
              : { Items: pageItems };
          }
          if (command instanceof BatchWriteCommand) {
            batchWriteCalls += 1;
            if (batchWriteCalls === 1) {
              return {
                UnprocessedItems: {
                  'placetrack-dev-data': [
                    command.input.RequestItems?.['placetrack-dev-data']?.[0]
                  ]
                }
              };
            }
            return { UnprocessedItems: {} };
          }
          return {};
        }
      )
    };
    const cleaned = await cleanupSyntheticData({
      docClient: cleanupClient as never,
      tableName: 'placetrack-dev-data',
      environment: 'dev',
      confirm: true
    });
    expect(cleaned).toEqual({ deletedCount: 7, dailyMetricsRebuilt: 1 });
    expect(tableScanPage).toBe(4);
    expect(batchWriteCalls).toBe(4);
    const commands = cleanupClient.send.mock.calls.map(([command]) => command);
    const scans = commands.filter((command): command is ScanCommand => command instanceof ScanCommand);
    expect(
      scans.filter((command) => command.input.ExpressionAttributeValues?.[':pk'] === 'STATS#DAILY')
    ).toHaveLength(1);

    const summaryWrite = commands.find((command): command is PutCommand => command instanceof PutCommand);
    expect(summaryWrite?.input.Item).toMatchObject({
      PK: 'STATS#SUMMARY',
      totalDrives: 1,
      publishedDrives: 1,
      APPLIED: 1
    });
    const deleteKeys = commands
      .filter((command) => command instanceof BatchWriteCommand)
      .flatMap((command) => command.input.RequestItems?.['placetrack-dev-data'] ?? [])
      .filter((request) => request.DeleteRequest)
      .map((request) => request.DeleteRequest?.Key);
    expect(deleteKeys).toContainEqual({ PK: 'APPLICATION#orphan-app', SK: 'META' });
    expect(deleteKeys).toContainEqual({
      PK: 'LOCK#DRIVE#syn-drv-0001#STUDENT#stu-1',
      SK: 'APPLICATION'
    });
    expect(deleteKeys).toContainEqual({
      PK: 'USER#stu-1',
      SK: 'NOTIFICATION#2026-12-10T00:03:00.000Z#notif-1'
    });
    expect(
      cleanupClient.send.mock.calls
        .map(([command]) => command)
        .filter((command) => command instanceof BatchWriteCommand)
        .some((command) =>
          command.input.RequestItems?.['placetrack-dev-data']?.some(
            (request) => request.PutRequest?.Item?.entityRecordType === 'DASHBOARD_DAILY'
          )
        )
    ).toBe(true);
  });
});
