import { randomUUID } from 'node:crypto';
import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { ConflictError, NotFoundError } from '../shared/errors.js';
import type { DynamoKey } from '../shared/pagination.js';
import type {
  Application,
  ApplicationStatus,
  InterviewMode,
  InterviewOutcome,
  InterviewRound,
  OfferRecord,
  Role
} from '../types/domain.js';
import { Keys } from './keys.js';

function isTxConflict(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'TransactionCanceledException' || name === 'ConditionalCheckFailedException';
}

export class ApplicationRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async createApplication(
    input: {
      driveId: string;
      studentId: string;
      studentEmail: string;
      studentName: string;
      studentDepartment?: string | undefined;
      studentCgpa?: number | undefined;
      resumeDocId?: string | undefined;
      coverNote?: string | undefined;
    },
    requestId: string
  ): Promise<Application> {
    const now = new Date().toISOString();
    const applicationId = randomUUID();
    const status: ApplicationStatus = 'APPLIED';

    const app: Application = {
      applicationId,
      driveId: input.driveId,
      studentId: input.studentId,
      studentEmail: input.studentEmail,
      studentName: input.studentName,
      ...(input.studentDepartment ? { studentDepartment: input.studentDepartment } : {}),
      ...(input.studentCgpa !== undefined ? { studentCgpa: input.studentCgpa } : {}),
      ...(input.resumeDocId ? { resumeDocId: input.resumeDocId } : {}),
      ...(input.coverNote ? { coverNote: input.coverNote } : {}),
      status,
      createdAt: now,
      updatedAt: now
    };

    const eventId = randomUUID();
    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...Keys.applicationLock(input.driveId, input.studentId),
                  entityRecordType: 'APPLICATION_LOCK',
                  applicationId,
                  createdAt: now
                },
                ConditionExpression: 'attribute_not_exists(PK)'
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...Keys.applicationMeta(applicationId),
                  ...Keys.applicationStatusGsi2(status, now, applicationId),
                  entityRecordType: 'APPLICATION',
                  ...app
                },
                ConditionExpression: 'attribute_not_exists(PK)'
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...Keys.driveApplication(input.driveId, applicationId),
                  entityRecordType: 'DRIVE_APPLICATION_INDEX',
                  ...app
                }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...Keys.studentApplication(input.studentId, now, applicationId),
                  entityRecordType: 'STUDENT_APPLICATION_INDEX',
                  ...app
                }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...Keys.auditEvent('APPLICATION', applicationId, now, eventId),
                  entityRecordType: 'AUDIT_EVENT',
                  eventId,
                  actorUserId: input.studentId,
                  actorRole: 'STUDENT',
                  action: 'APPLICATION_SUBMITTED',
                  entityType: 'APPLICATION',
                  entityId: applicationId,
                  timestamp: now,
                  requestId,
                  outcome: 'SUCCESS',
                  diff: { driveId: input.driveId, status }
                },
                ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
              }
            }
          ]
        })
      );
    } catch (err) {
      if (isTxConflict(err)) {
        throw new ConflictError('You have already applied to this drive.');
      }
      throw err;
    }

    return app;
  }

  async getApplicationById(applicationId: string): Promise<Application | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.applicationMeta(applicationId)
      })
    );
    return res.Item ? (res.Item as Application) : null;
  }

  async listApplicationsByDrive(
    driveId: string,
    options: { limit: number; exclusiveStartKey?: DynamoKey | undefined }
  ): Promise<{ items: Application[]; lastEvaluatedKey?: DynamoKey }> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
        ExpressionAttributeValues: {
          ':pk': `DRIVE#${driveId}`,
          ':skPrefix': 'APPLICATION#'
        },
        Limit: options.limit,
        ...(options.exclusiveStartKey ? { ExclusiveStartKey: options.exclusiveStartKey } : {})
      })
    );
    return {
      items: (res.Items ?? []) as Application[],
      ...(res.LastEvaluatedKey ? { lastEvaluatedKey: res.LastEvaluatedKey as DynamoKey } : {})
    };
  }

  async listApplicationsByStudent(
    studentId: string,
    options: { limit: number; exclusiveStartKey?: DynamoKey | undefined }
  ): Promise<{ items: Application[]; lastEvaluatedKey?: DynamoKey }> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
        ExpressionAttributeValues: {
          ':pk': `USER#${studentId}`,
          ':skPrefix': 'APPLICATION#'
        },
        ScanIndexForward: false,
        Limit: options.limit,
        ...(options.exclusiveStartKey ? { ExclusiveStartKey: options.exclusiveStartKey } : {})
      })
    );
    return {
      items: (res.Items ?? []) as Application[],
      ...(res.LastEvaluatedKey ? { lastEvaluatedKey: res.LastEvaluatedKey as DynamoKey } : {})
    };
  }

  async updateApplicationStatus(
    app: Application,
    nextStatus: ApplicationStatus,
    actor: { actorUserId: string; actorRole: Role; requestId: string; reason?: string | undefined }
  ): Promise<Application> {
    const now = new Date().toISOString();
    const eventId = randomUUID();
    const gsi2 = Keys.applicationStatusGsi2(nextStatus, now, app.applicationId);

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: Keys.applicationMeta(app.applicationId),
                UpdateExpression:
                  'SET #status = :nextStatus, #GSI2PK = :gsi2pk, #GSI2SK = :gsi2sk, #updatedAt = :updatedAt',
                ConditionExpression: '#status = :expectedStatus',
                ExpressionAttributeNames: {
                  '#status': 'status',
                  '#GSI2PK': 'GSI2PK',
                  '#GSI2SK': 'GSI2SK',
                  '#updatedAt': 'updatedAt'
                },
                ExpressionAttributeValues: {
                  ':nextStatus': nextStatus,
                  ':expectedStatus': app.status,
                  ':gsi2pk': gsi2.GSI2PK,
                  ':gsi2sk': gsi2.GSI2SK,
                  ':updatedAt': now
                }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: Keys.driveApplication(app.driveId, app.applicationId),
                UpdateExpression: 'SET #status = :nextStatus, #updatedAt = :updatedAt',
                ExpressionAttributeNames: { '#status': 'status', '#updatedAt': 'updatedAt' },
                ExpressionAttributeValues: { ':nextStatus': nextStatus, ':updatedAt': now }
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: Keys.studentApplication(app.studentId, app.createdAt, app.applicationId),
                UpdateExpression: 'SET #status = :nextStatus, #updatedAt = :updatedAt',
                ExpressionAttributeNames: { '#status': 'status', '#updatedAt': 'updatedAt' },
                ExpressionAttributeValues: { ':nextStatus': nextStatus, ':updatedAt': now }
              }
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  ...Keys.auditEvent('APPLICATION', app.applicationId, now, eventId),
                  entityRecordType: 'AUDIT_EVENT',
                  eventId,
                  actorUserId: actor.actorUserId,
                  actorRole: actor.actorRole,
                  action: 'APPLICATION_STATUS_UPDATED',
                  entityType: 'APPLICATION',
                  entityId: app.applicationId,
                  timestamp: now,
                  requestId: actor.requestId,
                  outcome: 'SUCCESS',
                  diff: {
                    from: app.status,
                    to: nextStatus,
                    ...(actor.reason ? { reason: actor.reason } : {})
                  }
                },
                ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
              }
            }
          ]
        })
      );
    } catch (err) {
      if (isTxConflict(err)) {
        throw new ConflictError('Application status changed concurrently. Please refresh and retry.');
      }
      throw err;
    }

    return {
      ...app,
      status: nextStatus,
      updatedAt: now
    };
  }

  async createRound(input: {
    applicationId: string;
    driveId: string;
    roundNumber: number;
    title: string;
    scheduledAt: string;
    mode: InterviewMode;
    meetingLinkOrVenue?: string | undefined;
    createdBy: string;
  }): Promise<InterviewRound> {
    const now = new Date().toISOString();
    const roundId = randomUUID();
    const round: InterviewRound = {
      roundId,
      applicationId: input.applicationId,
      driveId: input.driveId,
      roundNumber: input.roundNumber,
      title: input.title,
      scheduledAt: input.scheduledAt,
      mode: input.mode,
      ...(input.meetingLinkOrVenue ? { meetingLinkOrVenue: input.meetingLinkOrVenue } : {}),
      outcome: 'SCHEDULED',
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now
    };

    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...Keys.interviewRound(input.applicationId, roundId),
          entityRecordType: 'INTERVIEW_ROUND',
          ...round
        },
        ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
      })
    );
    return round;
  }

  async listRounds(applicationId: string): Promise<InterviewRound[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
        ExpressionAttributeValues: {
          ':pk': `APPLICATION#${applicationId}`,
          ':skPrefix': 'ROUND#'
        }
      })
    );
    return (res.Items ?? []) as InterviewRound[];
  }

  async updateRound(
    applicationId: string,
    roundId: string,
    updates: {
      outcome?: InterviewOutcome | undefined;
      feedback?: string | undefined;
      scheduledAt?: string | undefined;
      meetingLinkOrVenue?: string | undefined;
    }
  ): Promise<InterviewRound> {
    const now = new Date().toISOString();
    const setClauses: string[] = ['#updatedAt = :updatedAt'];
    const names: Record<string, string> = { '#updatedAt': 'updatedAt' };
    const values: Record<string, unknown> = { ':updatedAt': now };

    const fields = ['outcome', 'feedback', 'scheduledAt', 'meetingLinkOrVenue'] as const;
    for (const f of fields) {
      const val = updates[f];
      if (val !== undefined) {
        names[`#${f}`] = f;
        values[`:${f}`] = val;
        setClauses.push(`#${f} = :${f}`);
      }
    }

    try {
      const res = await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.interviewRound(applicationId, roundId),
          UpdateExpression: `SET ${setClauses.join(', ')}`,
          ConditionExpression: 'attribute_exists(PK) AND attribute_exists(SK)',
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW'
        })
      );
      if (!res.Attributes) {
        throw new NotFoundError('Interview round not found.');
      }
      return res.Attributes as InterviewRound;
    } catch (err) {
      if (isTxConflict(err)) {
        throw new NotFoundError('Interview round not found.');
      }
      throw err;
    }
  }

  async issueOffer(input: {
    applicationId: string;
    driveId: string;
    studentId: string;
    packageLpa: number;
    joiningDate: string;
    offerDocId?: string | undefined;
    notes?: string | undefined;
    issuedBy: string;
  }): Promise<OfferRecord> {
    const now = new Date().toISOString();
    const offer: OfferRecord = {
      applicationId: input.applicationId,
      driveId: input.driveId,
      studentId: input.studentId,
      packageLpa: input.packageLpa,
      joiningDate: input.joiningDate,
      ...(input.offerDocId ? { offerDocId: input.offerDocId } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
      issuedBy: input.issuedBy,
      issuedAt: now
    };

    try {
      await this.docClient.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            ...Keys.offerRecord(input.applicationId),
            entityRecordType: 'OFFER',
            ...offer
          },
          ConditionExpression: 'attribute_not_exists(SK)'
        })
      );
    } catch (err) {
      if (isTxConflict(err)) {
        throw new ConflictError('An offer has already been issued for this application.');
      }
      throw err;
    }

    return offer;
  }

  async getOffer(applicationId: string): Promise<OfferRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.offerRecord(applicationId)
      })
    );
    return res.Item ? (res.Item as OfferRecord) : null;
  }
}
