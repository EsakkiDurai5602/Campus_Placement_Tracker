import { randomUUID } from 'node:crypto';
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { ConflictError, NotFoundError } from '../shared/errors.js';
import type { AccountStatus, Role, UserProfile } from '../types/domain.js';
import { Keys } from './keys.js';

export interface CreateUserInput {
  userId: string;
  email: string;
  fullName: string;
  role: Role;
  department?: string | undefined;
  graduationYear?: number | undefined;
  cgpa?: number | undefined;
  companyName?: string | undefined;
}

export interface UpdateProfileInput {
  fullName?: string | undefined;
  department?: string | undefined;
  graduationYear?: number | undefined;
  cgpa?: number | undefined;
  companyName?: string | undefined;
}

export interface ActorMeta {
  actorUserId: string;
  actorRole: Role | 'SYSTEM';
  requestId: string;
}

function isConditionalFailure(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const name = (err as { name?: string }).name;
  return name === 'ConditionalCheckFailedException' || name === 'TransactionCanceledException';
}

function toUserProfile(item: Record<string, unknown>): UserProfile {
  const profile: UserProfile = {
    userId: String(item.userId),
    email: String(item.email),
    fullName: String(item.fullName),
    role: item.role as Role,
    status: item.status as UserProfile['status'],
    createdAt: String(item.createdAt),
    updatedAt: String(item.updatedAt)
  };
  if (typeof item.department === 'string') profile.department = item.department;
  if (typeof item.graduationYear === 'number') profile.graduationYear = item.graduationYear;
  if (typeof item.cgpa === 'number') profile.cgpa = item.cgpa;
  if (typeof item.companyName === 'string') profile.companyName = item.companyName;
  return profile;
}

export class UserRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async getUserById(userId: string): Promise<UserProfile | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.userProfile(userId)
      })
    );
    if (!res.Item) {
      return null;
    }
    return toUserProfile(res.Item);
  }

  async getUserByEmail(email: string): Promise<UserProfile | null> {
    const normalized = email.trim().toLowerCase();
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `EMAIL#${normalized}`
        },
        Limit: 1
      })
    );
    const first = res.Items?.[0];
    return first ? toUserProfile(first) : null;
  }

  async createUser(input: CreateUserInput, actor: ActorMeta): Promise<UserProfile> {
    const now = new Date().toISOString();
    const normalizedEmail = input.email.trim().toLowerCase();
    const profileItem: Record<string, unknown> = {
      ...Keys.userProfile(input.userId),
      ...Keys.userEmailGsi1(normalizedEmail, input.userId),
      ...Keys.userRoleGsi2(input.role, input.userId),
      entityRecordType: 'USER_PROFILE',
      userId: input.userId,
      email: normalizedEmail,
      fullName: input.fullName,
      role: input.role,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now
    };
    if (input.department !== undefined) profileItem.department = input.department;
    if (input.graduationYear !== undefined) profileItem.graduationYear = input.graduationYear;
    if (input.cgpa !== undefined) profileItem.cgpa = input.cgpa;
    if (input.companyName !== undefined) profileItem.companyName = input.companyName;

    const eventId = randomUUID();
    const auditItem = {
      ...Keys.auditEvent('USER', input.userId, now, eventId),
      entityRecordType: 'AUDIT_EVENT',
      eventId,
      actorUserId: actor.actorUserId,
      actorRole: actor.actorRole,
      action: input.role === 'STUDENT' ? 'STUDENT_REGISTERED' : 'USER_PROVISIONED',
      entityType: 'USER',
      entityId: input.userId,
      timestamp: now,
      requestId: actor.requestId,
      outcome: 'SUCCESS',
      diff: { role: input.role }
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: profileItem,
                ConditionExpression: 'attribute_not_exists(PK)'
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: auditItem,
                ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
              }
            }
          ]
        })
      );
    } catch (err) {
      if (isConditionalFailure(err)) {
        throw new ConflictError('User already exists.');
      }
      throw err;
    }

    return toUserProfile(profileItem);
  }

  async updateProfile(userId: string, updates: UpdateProfileInput): Promise<UserProfile> {
    const now = new Date().toISOString();
    const setClauses: string[] = ['#updatedAt = :updatedAt'];
    const names: Record<string, string> = { '#updatedAt': 'updatedAt' };
    const values: Record<string, unknown> = { ':updatedAt': now };

    const allowedFields: Array<keyof UpdateProfileInput> = [
      'fullName',
      'department',
      'graduationYear',
      'cgpa',
      'companyName'
    ];

    for (const field of allowedFields) {
      const value = updates[field];
      if (value !== undefined) {
        names[`#${field}`] = field;
        values[`:${field}`] = value;
        setClauses.push(`#${field} = :${field}`);
      }
    }

    try {
      const res = await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.userProfile(userId),
          UpdateExpression: `SET ${setClauses.join(', ')}`,
          ConditionExpression: 'attribute_exists(PK)',
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW'
        })
      );
      if (!res.Attributes) {
        throw new NotFoundError('User profile was not found.');
      }
      return toUserProfile(res.Attributes);
    } catch (err) {
      if (isConditionalFailure(err)) {
        throw new NotFoundError('User profile was not found.');
      }
      throw err;
    }
  }

  async listUsersByRole(options: {
    role: Role;
    search?: string | undefined;
    limit: number;
    exclusiveStartKey?: Record<string, unknown> | undefined;
  }): Promise<{ items: UserProfile[]; lastEvaluatedKey?: Record<string, unknown> }> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `ROLE#${options.role}`
        },
        Limit: options.limit,
        ...(options.exclusiveStartKey ? { ExclusiveStartKey: options.exclusiveStartKey } : {})
      })
    );

    const search = options.search?.trim().toLowerCase();
    let items = (res.Items ?? []).map(toUserProfile);
    if (search) {
      items = items.filter(
        (u) =>
          u.fullName.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search) ||
          (u.department ?? '').toLowerCase().includes(search)
      );
    }

    return {
      items,
      ...(res.LastEvaluatedKey ? { lastEvaluatedKey: res.LastEvaluatedKey } : {})
    };
  }

  async updateUserStatus(
    userId: string,
    status: AccountStatus,
    actor: ActorMeta
  ): Promise<UserProfile> {
    const now = new Date().toISOString();
    const eventId = randomUUID();

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: Keys.userProfile(userId),
                UpdateExpression: 'SET #status = :status, #updatedAt = :updatedAt',
                ConditionExpression: 'attribute_exists(PK)',
                ExpressionAttributeNames: {
                  '#status': 'status',
                  '#updatedAt': 'updatedAt'
                },
                ExpressionAttributeValues: {
                  ':status': status,
                  ':updatedAt': now
                }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...Keys.auditEvent('USER', userId, now, eventId),
                  entityRecordType: 'AUDIT_EVENT',
                  eventId,
                  actorUserId: actor.actorUserId,
                  actorRole: actor.actorRole,
                  action: status === 'DISABLED' ? 'USER_BLOCKED' : 'USER_UNBLOCKED',
                  entityType: 'USER',
                  entityId: userId,
                  timestamp: now,
                  requestId: actor.requestId,
                  outcome: 'SUCCESS',
                  diff: { status }
                },
                ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
              }
            }
          ]
        })
      );
    } catch (err) {
      if (isConditionalFailure(err)) {
        throw new NotFoundError('User profile was not found.');
      }
      throw err;
    }

    const updated = await this.getUserById(userId);
    if (!updated) {
      throw new NotFoundError('User profile was not found.');
    }
    return updated;
  }
}
