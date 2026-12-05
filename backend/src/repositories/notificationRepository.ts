import { randomUUID } from 'node:crypto';
import {
  PutCommand,
  QueryCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { NotFoundError } from '../shared/errors.js';
import type { DynamoKey } from '../shared/pagination.js';
import type { NotificationItem } from '../types/domain.js';
import { Keys } from './keys.js';

export class NotificationRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async createNotification(input: {
    userId: string;
    type: string;
    title: string;
    message: string;
    entityType: string;
    entityId: string;
  }): Promise<NotificationItem> {
    const now = new Date().toISOString();
    const notificationId = randomUUID();
    const item: NotificationItem = {
      notificationId,
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      entityType: input.entityType,
      entityId: input.entityId,
      read: false,
      createdAt: now
    };

    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...Keys.notification(input.userId, now, notificationId),
          entityRecordType: 'NOTIFICATION',
          ...item
        }
      })
    );
    return item;
  }

  async listByUser(
    userId: string,
    options: { limit: number; exclusiveStartKey?: DynamoKey | undefined }
  ): Promise<{ items: NotificationItem[]; lastEvaluatedKey?: DynamoKey }> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `USER#${userId}`,
          ':prefix': 'NOTIFICATION#'
        },
        ScanIndexForward: false,
        Limit: options.limit,
        ...(options.exclusiveStartKey ? { ExclusiveStartKey: options.exclusiveStartKey } : {})
      })
    );
    return {
      items: (res.Items ?? []) as NotificationItem[],
      ...(res.LastEvaluatedKey ? { lastEvaluatedKey: res.LastEvaluatedKey as DynamoKey } : {})
    };
  }

  async markRead(userId: string, notificationId: string): Promise<NotificationItem> {
    // Query bounded partition for user's notifications to resolve exact SK safely
    const list = await this.listByUser(userId, { limit: 100 });
    const target = list.items.find((n) => n.notificationId === notificationId);
    if (!target) {
      throw new NotFoundError('Notification not found.');
    }

    const res = await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.notification(userId, target.createdAt, notificationId),
        UpdateExpression: 'SET #read = :read',
        ConditionExpression: 'attribute_exists(PK) AND attribute_exists(SK)',
        ExpressionAttributeNames: { '#read': 'read' },
        ExpressionAttributeValues: { ':read': true },
        ReturnValues: 'ALL_NEW'
      })
    );
    return (res.Attributes ?? { ...target, read: true }) as NotificationItem;
  }
}
