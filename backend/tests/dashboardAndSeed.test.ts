import { describe, expect, it, vi } from 'vitest';
import {
  buildSyntheticDataset,
  seedSyntheticData,
  cleanupSyntheticData
} from '../src/scripts/seedSyntheticData.js';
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

    const cleanupClient = {
      send: vi
        .fn()
        .mockResolvedValueOnce({
          Items: [
            { PK: 'DRIVE#syn-1', SK: 'META', isSynthetic: true },
            { PK: 'DRIVE#real-1', SK: 'META', isSynthetic: false }
          ]
        })
        .mockResolvedValueOnce({ UnprocessedItems: {} })
    };
    const cleaned = await cleanupSyntheticData({
      docClient: cleanupClient as never,
      tableName: 'placetrack-dev-data',
      environment: 'dev',
      confirm: true
    });
    expect(cleaned.deletedCount).toBe(1);
  });
});
