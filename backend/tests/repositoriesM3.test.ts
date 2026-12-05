import { describe, expect, it, vi } from 'vitest';
import {
  BatchGetCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { DriveRepository } from '../src/repositories/driveRepository.js';
import { ApplicationRepository } from '../src/repositories/applicationRepository.js';
import { NotificationRepository } from '../src/repositories/notificationRepository.js';
import { WsConnectionRepository } from '../src/repositories/wsConnectionRepository.js';
import { DashboardRepository } from '../src/repositories/dashboardRepository.js';
import { ConflictError, NotFoundError } from '../src/shared/errors.js';

describe('Milestone 3 Repositories', () => {
  it('DriveRepository creates, queries by status/recruiter, updates, and transitions drives', async () => {
    const docClient = { send: vi.fn() };
    docClient.send
      .mockResolvedValueOnce({}) // createDrive
      .mockResolvedValueOnce({ Item: { driveId: 'd1', status: 'DRAFT', closeAt: '2026-12-30T00:00:00Z' } }) // get
      .mockResolvedValueOnce({ Attributes: { driveId: 'd1', roleTitle: 'SDE II' } }) // update
      .mockResolvedValueOnce({}) // transition
      .mockResolvedValueOnce({ Items: [{ driveId: 'd1' }] }) // listByStatus
      .mockResolvedValueOnce({ Items: [{ driveId: 'd1' }] }) // listByRecruiter GSI2
      .mockResolvedValueOnce({ Responses: { tbl: [{ driveId: 'd1' }] } }); // BatchGet

    const repo = new DriveRepository(docClient as never, 'tbl');
    const created = await repo.createDrive(
      {
        companyName: 'Acme',
        roleTitle: 'SDE',
        description: 'Cloud',
        eligibility: { minCgpa: 7, allowedDepartments: ['CSE'] },
        locations: ['Pune'],
        requiredDocuments: ['RESUME'],
        assignedRecruiterIds: ['rec-1'],
        openAt: '2026-12-01T00:00:00Z',
        closeAt: '2026-12-30T00:00:00Z',
        createdBy: 'tpo-1'
      },
      { actorUserId: 'tpo-1', actorRole: 'TPO', requestId: 'r1' }
    );
    expect(created.status).toBe('DRAFT');
    expect(docClient.send.mock.calls[0]?.[0]).toBeInstanceOf(TransactWriteCommand);

    const fetched = await repo.getDriveById('d1');
    expect(fetched?.driveId).toBe('d1');
    expect(docClient.send.mock.calls[1]?.[0]).toBeInstanceOf(GetCommand);

    const updated = await repo.updateDrive('d1', { roleTitle: 'SDE II', companyName: 'Acme 2' });
    expect(updated.roleTitle).toBe('SDE II');
    expect(docClient.send.mock.calls[2]?.[0]).toBeInstanceOf(UpdateCommand);

    const transitioned = await repo.transitionDriveStatus(
      { ...created, driveId: 'd1' },
      'PUBLISHED',
      { actorUserId: 'tpo-1', actorRole: 'TPO', requestId: 'r2' }
    );
    expect(transitioned.status).toBe('PUBLISHED');

    const byStatus = await repo.listDrivesByStatus({
      status: 'PUBLISHED',
      companyPrefix: 'ac',
      department: 'CSE',
      limit: 10
    });
    expect(byStatus.items).toHaveLength(1);
    expect(docClient.send.mock.calls[4]?.[0]).toBeInstanceOf(QueryCommand);

    const byRec = await repo.listDrivesByRecruiter('rec-1', { limit: 10 });
    expect(byRec.items).toHaveLength(1);
    expect(docClient.send.mock.calls[6]?.[0]).toBeInstanceOf(BatchGetCommand);
  });

  it('ApplicationRepository enforces lock uniqueness, lists, updates status, rounds, and offers', async () => {
    const docClient = { send: vi.fn() };
    docClient.send
      .mockResolvedValueOnce({}) // createApplication
      .mockRejectedValueOnce(Object.assign(new Error('tx'), { name: 'TransactionCanceledException' })) // dup
      .mockResolvedValueOnce({ Item: { applicationId: 'a1', status: 'APPLIED' } }) // get
      .mockResolvedValueOnce({ Items: [{ applicationId: 'a1' }] }) // byDrive
      .mockResolvedValueOnce({ Items: [{ applicationId: 'a1' }] }) // byStudent
      .mockResolvedValueOnce({}) // updateStatus
      .mockResolvedValueOnce({}) // createRound
      .mockResolvedValueOnce({ Items: [{ roundId: 'rnd-1' }] }) // listRounds
      .mockResolvedValueOnce({ Attributes: { roundId: 'rnd-1', outcome: 'PASSED' } }) // updateRound
      .mockResolvedValueOnce({}) // issueOffer
      .mockResolvedValueOnce({ Item: { applicationId: 'a1', packageLpa: 12 } }); // getOffer

    const repo = new ApplicationRepository(docClient as never, 'tbl');
    const app = await repo.createApplication(
      {
        driveId: 'd1',
        studentId: 's1',
        studentEmail: 's1@campus.edu',
        studentName: 'S1'
      },
      'req-1'
    );
    expect(app.status).toBe('APPLIED');

    await expect(
      repo.createApplication(
        { driveId: 'd1', studentId: 's1', studentEmail: 's1@campus.edu', studentName: 'S1' },
        'req-2'
      )
    ).rejects.toThrow(ConflictError);

    expect((await repo.getApplicationById('a1'))?.applicationId).toBe('a1');
    expect((await repo.listApplicationsByDrive('d1', { limit: 10 })).items).toHaveLength(1);
    expect((await repo.listApplicationsByStudent('s1', { limit: 10 })).items).toHaveLength(1);

    const st = await repo.updateApplicationStatus(app, 'SHORTLISTED', {
      actorUserId: 'rec-1',
      actorRole: 'RECRUITER',
      requestId: 'req-3'
    });
    expect(st.status).toBe('SHORTLISTED');

    const round = await repo.createRound({
      applicationId: 'a1',
      driveId: 'd1',
      roundNumber: 1,
      title: 'Tech',
      scheduledAt: '2026-12-10T10:00:00Z',
      mode: 'ONLINE',
      createdBy: 'rec-1'
    });
    expect(round.outcome).toBe('SCHEDULED');
    expect(await repo.listRounds('a1')).toHaveLength(1);
    expect((await repo.updateRound('a1', 'rnd-1', { outcome: 'PASSED' })).outcome).toBe('PASSED');

    const offer = await repo.issueOffer({
      applicationId: 'a1',
      driveId: 'd1',
      studentId: 's1',
      packageLpa: 12,
      joiningDate: '2027-07-01',
      issuedBy: 'rec-1'
    });
    expect(offer.packageLpa).toBe(12);
    expect((await repo.getOffer('a1'))?.packageLpa).toBe(12);
  });

  it('Notification, WsConnection, and Dashboard repositories handle reads and updates', async () => {
    const docClient = { send: vi.fn() };
    docClient.send
      .mockResolvedValueOnce({}) // createNotification
      .mockResolvedValueOnce({ Items: [{ notificationId: 'n1', createdAt: '2026-12-05T00:00:00Z', read: false }] }) // listByUser inside markRead
      .mockResolvedValueOnce({ Attributes: { notificationId: 'n1', read: true } }); // markRead Update

    const notifRepo = new NotificationRepository(docClient as never, 'tbl');
    await notifRepo.createNotification({
      userId: 'u1',
      type: 'TEST',
      title: 'Hi',
      message: 'Body',
      entityType: 'APPLICATION',
      entityId: 'a1'
    });
    const marked = await notifRepo.markRead('u1', 'n1');
    expect(marked.read).toBe(true);

    // Missing notification -> NotFoundError
    docClient.send.mockResolvedValueOnce({ Items: [] });
    await expect(notifRepo.markRead('u1', 'missing')).rejects.toThrow(NotFoundError);

    // WS repo
    const wsClient = { send: vi.fn() };
    wsClient.send
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ Item: { userId: 'u1' } })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ Items: [{ connectionId: 'c1', userId: 'u1', role: 'STUDENT' }] });

    const wsRepo = new WsConnectionRepository(wsClient as never, 'tbl');
    await wsRepo.saveConnection('c1', 'u1', 'STUDENT');
    expect(wsClient.send.mock.calls[0]?.[0]).toBeInstanceOf(PutCommand);
    await wsRepo.deleteConnection('c1');
    expect(wsClient.send.mock.calls[3]?.[0]).toBeInstanceOf(DeleteCommand);
    expect(await wsRepo.listConnectionsForUser('u1')).toHaveLength(1);

    // Dashboard repo
    const dashClient = { send: vi.fn().mockResolvedValue({}) };
    dashClient.send
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ Item: { totalDrives: 5, publishedDrives: 3, APPLIED: 10 } })
      .mockResolvedValueOnce({ Items: [{ SK: '2026-12-05', drivesCreated: 2, applicationsSubmitted: 8 }] });

    const dashRepo = new DashboardRepository(dashClient as never, 'tbl');
    await dashRepo.incrementDriveCounters('2026-12-05', 1);
    await dashRepo.incrementPublishedDrives(1);
    await dashRepo.incrementApplicationCreated('2026-12-05');
    await dashRepo.recordStatusTransition('APPLIED', 'SHORTLISTED');
    const summary = await dashRepo.getSummary();
    expect(summary.totalDrives).toBe(5);
    expect(summary.statusCounts.APPLIED).toBe(10);
    const daily = await dashRepo.getDailyMetrics('2026-12-01', '2026-12-05');
    expect(daily[0]?.applicationsSubmitted).toBe(8);
  });
});
