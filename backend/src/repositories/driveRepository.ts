import { randomUUID } from 'node:crypto';
import {
  BatchGetCommand,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { ConflictError, NotFoundError } from '../shared/errors.js';
import type { DynamoKey } from '../shared/pagination.js';
import type { DriveStatus, PlacementDrive, Role } from '../types/domain.js';
import { Keys } from './keys.js';

export interface CreateDriveInput {
  companyName: string;
  roleTitle: string;
  description: string;
  eligibility: PlacementDrive['eligibility'];
  packageRangeLpa?: PlacementDrive['packageRangeLpa'] | undefined;
  locations: string[];
  requiredDocuments: string[];
  assignedRecruiterIds: string[];
  openAt: string;
  closeAt: string;
  createdBy: string;
}

export type UpdateDriveInput = {
  [K in keyof CreateDriveInput]?: CreateDriveInput[K] | undefined;
};

export interface ListDrivesFilter {
  status: DriveStatus;
  companyPrefix?: string | undefined;
  department?: string | undefined;
  limit: number;
  exclusiveStartKey?: DynamoKey | undefined;
}

function toDrive(item: Record<string, unknown>): PlacementDrive {
  return item as unknown as PlacementDrive;
}

export class DriveRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async createDrive(
    input: CreateDriveInput,
    actor: { actorUserId: string; actorRole: Role; requestId: string }
  ): Promise<PlacementDrive> {
    const now = new Date().toISOString();
    const driveId = randomUUID();
    const status: DriveStatus = 'DRAFT';

    const drive: PlacementDrive = {
      driveId,
      companyName: input.companyName,
      companyNameLower: input.companyName.toLowerCase(),
      roleTitle: input.roleTitle,
      description: input.description,
      eligibility: input.eligibility,
      ...(input.packageRangeLpa ? { packageRangeLpa: input.packageRangeLpa } : {}),
      locations: input.locations,
      requiredDocuments: input.requiredDocuments,
      assignedRecruiterIds: input.assignedRecruiterIds,
      openAt: input.openAt,
      closeAt: input.closeAt,
      status,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now
    };

    const eventId = randomUUID();
    const transactItems: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']> = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...Keys.driveMeta(driveId),
            ...Keys.driveStatusGsi1(status, input.closeAt, driveId),
            entityRecordType: 'PLACEMENT_DRIVE',
            ...drive
          },
          ConditionExpression: 'attribute_not_exists(PK)'
        }
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...Keys.auditEvent('DRIVE', driveId, now, eventId),
            entityRecordType: 'AUDIT_EVENT',
            eventId,
            actorUserId: actor.actorUserId,
            actorRole: actor.actorRole,
            action: 'DRIVE_CREATED',
            entityType: 'DRIVE',
            entityId: driveId,
            timestamp: now,
            requestId: actor.requestId,
            outcome: 'SUCCESS',
            diff: { status, companyName: input.companyName }
          },
          ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
        }
      }
    ];

    for (const recruiterId of input.assignedRecruiterIds) {
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            ...Keys.recruiterDrive(driveId, recruiterId),
            entityRecordType: 'RECRUITER_ASSIGNMENT',
            driveId,
            recruiterId,
            assignedAt: now
          }
        }
      });
    }

    await this.docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    return drive;
  }

  async getDriveById(driveId: string): Promise<PlacementDrive | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.driveMeta(driveId)
      })
    );
    return res.Item ? toDrive(res.Item) : null;
  }

  async updateDrive(
    driveId: string,
    updates: UpdateDriveInput
  ): Promise<PlacementDrive> {
    const now = new Date().toISOString();
    const setClauses: string[] = ['#updatedAt = :updatedAt'];
    const names: Record<string, string> = { '#updatedAt': 'updatedAt' };
    const values: Record<string, unknown> = { ':updatedAt': now };

    const simpleFields: Array<keyof CreateDriveInput> = [
      'companyName',
      'roleTitle',
      'description',
      'eligibility',
      'packageRangeLpa',
      'locations',
      'requiredDocuments',
      'assignedRecruiterIds',
      'openAt',
      'closeAt'
    ];

    for (const field of simpleFields) {
      const value = updates[field];
      if (value !== undefined) {
        names[`#${field}`] = field;
        values[`:${field}`] = value;
        setClauses.push(`#${field} = :${field}`);
      }
    }
    if (updates.companyName !== undefined) {
      names['#companyNameLower'] = 'companyNameLower';
      values[':companyNameLower'] = updates.companyName.toLowerCase();
      setClauses.push('#companyNameLower = :companyNameLower');
    }

    const res = await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.driveMeta(driveId),
        UpdateExpression: `SET ${setClauses.join(', ')}`,
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        ReturnValues: 'ALL_NEW'
      })
    );
    if (!res.Attributes) {
      throw new NotFoundError('Placement drive was not found.');
    }
    return toDrive(res.Attributes);
  }

  async transitionDriveStatus(
    drive: PlacementDrive,
    nextStatus: DriveStatus,
    actor: { actorUserId: string; actorRole: Role; requestId: string }
  ): Promise<PlacementDrive> {
    const now = new Date().toISOString();
    const eventId = randomUUID();
    const gsi1 = Keys.driveStatusGsi1(nextStatus, drive.closeAt, drive.driveId);

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: Keys.driveMeta(drive.driveId),
                UpdateExpression:
                  'SET #status = :nextStatus, #GSI1PK = :gsi1pk, #GSI1SK = :gsi1sk, #updatedAt = :updatedAt',
                ConditionExpression: '#status = :expectedStatus',
                ExpressionAttributeNames: {
                  '#status': 'status',
                  '#GSI1PK': 'GSI1PK',
                  '#GSI1SK': 'GSI1SK',
                  '#updatedAt': 'updatedAt'
                },
                ExpressionAttributeValues: {
                  ':nextStatus': nextStatus,
                  ':expectedStatus': drive.status,
                  ':gsi1pk': gsi1.GSI1PK,
                  ':gsi1sk': gsi1.GSI1SK,
                  ':updatedAt': now
                }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...Keys.auditEvent('DRIVE', drive.driveId, now, eventId),
                  entityRecordType: 'AUDIT_EVENT',
                  eventId,
                  actorUserId: actor.actorUserId,
                  actorRole: actor.actorRole,
                  action: `DRIVE_${nextStatus}`,
                  entityType: 'DRIVE',
                  entityId: drive.driveId,
                  timestamp: now,
                  requestId: actor.requestId,
                  outcome: 'SUCCESS',
                  diff: { from: drive.status, to: nextStatus }
                },
                ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
              }
            }
          ]
        })
      );
    } catch (err) {
      if (err && typeof err === 'object' && (err as { name?: string }).name === 'TransactionCanceledException') {
        throw new ConflictError('Drive status changed concurrently. Please retry.');
      }
      throw err;
    }

    return {
      ...drive,
      status: nextStatus,
      updatedAt: now
    };
  }

  async listDrivesByStatus(filter: ListDrivesFilter): Promise<{
    items: PlacementDrive[];
    lastEvaluatedKey?: DynamoKey;
  }> {
    const filterClauses: string[] = [];
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {
      ':pk': `DRIVES#${filter.status}`
    };

    if (filter.companyPrefix) {
      names['#companyNameLower'] = 'companyNameLower';
      values[':prefix'] = filter.companyPrefix.toLowerCase();
      filterClauses.push('begins_with(#companyNameLower, :prefix)');
    }
    if (filter.department) {
      names['#eligibility'] = 'eligibility';
      names['#allowedDepartments'] = 'allowedDepartments';
      values[':dept'] = filter.department;
      filterClauses.push('contains(#eligibility.#allowedDepartments, :dept)');
    }

    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk',
        ...(filterClauses.length > 0 ? { FilterExpression: filterClauses.join(' AND ') } : {}),
        ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
        ExpressionAttributeValues: values,
        Limit: filter.limit,
        ...(filter.exclusiveStartKey ? { ExclusiveStartKey: filter.exclusiveStartKey } : {})
      })
    );

    return {
      items: (res.Items ?? []).map(toDrive),
      ...(res.LastEvaluatedKey ? { lastEvaluatedKey: res.LastEvaluatedKey as DynamoKey } : {})
    };
  }

  async listDrivesByRecruiter(
    recruiterId: string,
    options: { limit: number; exclusiveStartKey?: DynamoKey | undefined }
  ): Promise<{ items: PlacementDrive[]; lastEvaluatedKey?: DynamoKey }> {
    const assignRes = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `RECRUITER#${recruiterId}`
        },
        Limit: options.limit,
        ...(options.exclusiveStartKey ? { ExclusiveStartKey: options.exclusiveStartKey } : {})
      })
    );

    const driveIds = (assignRes.Items ?? [])
      .map((item) => item.driveId as string | undefined)
      .filter((id): id is string => Boolean(id));

    if (driveIds.length === 0) {
      return { items: [] };
    }

    const batchRes = await this.docClient.send(
      new BatchGetCommand({
        RequestItems: {
          [this.tableName]: {
            Keys: driveIds.map((id) => Keys.driveMeta(id))
          }
        }
      })
    );

    const items = ((batchRes.Responses?.[this.tableName] ?? []) as Record<string, unknown>[]).map(toDrive);
    return {
      items,
      ...(assignRes.LastEvaluatedKey
        ? { lastEvaluatedKey: assignRes.LastEvaluatedKey as DynamoKey }
        : {})
    };
  }
}
