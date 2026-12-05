import { describe, expect, it, vi } from 'vitest';
import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { UserRepository } from '../src/repositories/userRepository.js';
import { AuditRepository } from '../src/repositories/auditRepository.js';
import { ConflictError } from '../src/shared/errors.js';

function createMockDocClient() {
  return {
    send: vi.fn()
  };
}

describe('UserRepository & AuditRepository (Single-Table DynamoDB)', () => {
  it('creates a STUDENT user with conditional check and audit entry via transaction', async () => {
    const docClient = createMockDocClient();
    docClient.send.mockResolvedValueOnce({});

    const repo = new UserRepository(docClient as never, 'placetrack-test');
    const user = await repo.createUser(
      {
        userId: 'u-1',
        email: 'Alice@Campus.edu',
        fullName: 'Alice Student',
        role: 'STUDENT',
        department: 'CSE',
        graduationYear: 2027
      },
      { actorUserId: 'u-1', actorRole: 'STUDENT', requestId: 'req-1' }
    );

    expect(user.email).toBe('alice@campus.edu');
    expect(user.role).toBe('STUDENT');
    expect(docClient.send).toHaveBeenCalledTimes(1);
    const cmd = docClient.send.mock.calls[0]?.[0];
    expect(cmd).toBeInstanceOf(TransactWriteCommand);
    expect(cmd.input.TransactItems).toHaveLength(2);
    expect(cmd.input.TransactItems[0].Put.ConditionExpression).toContain('attribute_not_exists');
    expect(cmd.input.TransactItems[0].Put.Item.GSI1PK).toBe('EMAIL#alice@campus.edu');
  });

  it('maps ConditionalCheckFailedException / TransactionCanceledException to ConflictError', async () => {
    const docClient = createMockDocClient();
    const err = new Error('Transaction cancelled');
    err.name = 'TransactionCanceledException';
    docClient.send.mockRejectedValueOnce(err);

    const repo = new UserRepository(docClient as never, 'placetrack-test');
    await expect(
      repo.createUser(
        { userId: 'u-1', email: 'a@b.com', fullName: 'A', role: 'STUDENT' },
        { actorUserId: 'u-1', actorRole: 'STUDENT', requestId: 'req-2' }
      )
    ).rejects.toThrow(ConflictError);
  });

  it('queries user by ID and by email via GSI1 without table scans', async () => {
    const docClient = createMockDocClient();
    docClient.send
      .mockResolvedValueOnce({
        Item: {
          PK: 'USER#u-1',
          SK: 'PROFILE',
          userId: 'u-1',
          email: 'a@campus.edu',
          fullName: 'Alice',
          role: 'STUDENT',
          status: 'ACTIVE',
          createdAt: '2026-12-05T00:00:00.000Z',
          updatedAt: '2026-12-05T00:00:00.000Z'
        }
      })
      .mockResolvedValueOnce({
        Items: [
          {
            userId: 'u-1',
            email: 'a@campus.edu',
            fullName: 'Alice',
            role: 'STUDENT',
            status: 'ACTIVE',
            createdAt: '2026-12-05T00:00:00.000Z',
            updatedAt: '2026-12-05T00:00:00.000Z'
          }
        ]
      });

    const repo = new UserRepository(docClient as never, 'placetrack-test');
    const byId = await repo.getUserById('u-1');
    const byEmail = await repo.getUserByEmail('A@Campus.edu');

    expect(byId?.userId).toBe('u-1');
    expect(byEmail?.email).toBe('a@campus.edu');
    expect(docClient.send.mock.calls[0]?.[0]).toBeInstanceOf(GetCommand);
    const queryCmd = docClient.send.mock.calls[1]?.[0];
    expect(queryCmd).toBeInstanceOf(QueryCommand);
    expect(queryCmd.input.IndexName).toBe('GSI1');
  });

  it('updates allowed profile fields safely using expression attribute values', async () => {
    const docClient = createMockDocClient();
    docClient.send.mockResolvedValueOnce({
      Attributes: {
        userId: 'u-1',
        email: 'a@campus.edu',
        fullName: 'Alice Updated',
        role: 'STUDENT',
        status: 'ACTIVE',
        cgpa: 8.9,
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T01:00:00.000Z'
      }
    });

    const repo = new UserRepository(docClient as never, 'placetrack-test');
    const updated = await repo.updateProfile('u-1', { fullName: 'Alice Updated', cgpa: 8.9 });
    expect(updated.fullName).toBe('Alice Updated');
    expect(docClient.send.mock.calls[0]?.[0]).toBeInstanceOf(UpdateCommand);
  });

  it('records immutable audit events and queries GSI3 with cursor pagination', async () => {
    const docClient = createMockDocClient();
    docClient.send
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        Items: [
          {
            eventId: 'evt-1',
            actorUserId: 'tpo-1',
            actorRole: 'TPO',
            action: 'USER_PROVISIONED',
            entityType: 'USER',
            entityId: 'rec-1',
            timestamp: '2026-12-05T02:00:00.000Z',
            requestId: 'req-9',
            outcome: 'SUCCESS'
          }
        ],
        LastEvaluatedKey: { GSI3PK: 'AUDIT#ALL', GSI3SK: '2026-12-05T02:00:00.000Z#evt-1', PK: 'ENTITY#USER#rec-1', SK: 'AUDIT#2026-12-05T02:00:00.000Z#evt-1' }
      });

    const auditRepo = new AuditRepository(docClient as never, 'placetrack-test');
    await auditRepo.recordEvent({
      eventId: 'evt-1',
      actorUserId: 'tpo-1',
      actorRole: 'TPO',
      action: 'USER_PROVISIONED',
      entityType: 'USER',
      entityId: 'rec-1',
      timestamp: '2026-12-05T02:00:00.000Z',
      requestId: 'req-9',
      outcome: 'SUCCESS'
    });
    expect(docClient.send.mock.calls[0]?.[0]).toBeInstanceOf(PutCommand);

    const page = await auditRepo.listAuditEvents({ limit: 20 });
    expect(page.items).toHaveLength(1);
    expect(page.lastEvaluatedKey).toBeDefined();
    const queryCmd = docClient.send.mock.calls[1]?.[0];
    expect(queryCmd).toBeInstanceOf(QueryCommand);
    expect(queryCmd.input.IndexName).toBe('GSI3');
    expect(queryCmd.input.ScanIndexForward).toBe(false);
  });
});
