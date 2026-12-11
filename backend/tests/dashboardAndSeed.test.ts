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

  it('batches writes during seed and cleans only isSynthetic records', async () => {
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

    const syntheticPages = [
      {
        Items: [{ PK: 'DRIVE#syn-1', SK: 'META', isSynthetic: true }],
        LastEvaluatedKey: { PK: 'DRIVE#syn-1', SK: 'META' }
      },
      { Items: [{ PK: 'USER#syn-1', SK: 'PROFILE', isSynthetic: true }] }
    ];
    let syntheticPage = 0;
    let batchWriteCalls = 0;
    const cleanupClient = {
      send: vi.fn(
        async (command: ScanCommand | BatchWriteCommand | PutCommand) => {
          if (command instanceof ScanCommand) {
            if (String(command.input.FilterExpression).includes('isSynthetic')) {
              return syntheticPages[syntheticPage++] ?? { Items: [] };
            }
            if (String(command.input.FilterExpression).includes('STATS#DAILY')) {
              return { Items: [{ PK: 'STATS#DAILY', SK: '2026-11-10' }] };
            }
            return {
              Items: [
                {
                  entityRecordType: 'PLACEMENT_DRIVE',
                  isSynthetic: false,
                  status: 'PUBLISHED',
                  createdAt: '2026-12-10T00:00:00.000Z'
                },
                {
                  entityRecordType: 'APPLICATION',
                  isSynthetic: false,
                  status: 'APPLIED',
                  createdAt: '2026-12-10T00:01:00.000Z'
                }
              ]
            };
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
    expect(cleaned).toEqual({ deletedCount: 2, dailyMetricsRebuilt: 1 });
    expect(syntheticPage).toBe(2);
    expect(batchWriteCalls).toBe(4);
    const commands = cleanupClient.send.mock.calls.map(([command]) => command);
    const scans = commands.filter((command): command is ScanCommand => command instanceof ScanCommand);
    expect(scans.filter((command) => command.input.FilterExpression === 'isSynthetic = :true')).toHaveLength(2);

    const summaryWrite = commands.find((command): command is PutCommand => command instanceof PutCommand);
    expect(summaryWrite?.input.Item).toMatchObject({
      PK: 'STATS#SUMMARY',
      totalDrives: 1,
      publishedDrives: 1,
      APPLIED: 1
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
