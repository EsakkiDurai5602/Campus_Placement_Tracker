import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import type { Role } from '../types/domain.js';
import { Keys } from './keys.js';

export interface WsConnectionRecord {
  connectionId: string;
  userId: string;
  role: Role;
  connectedAt: string;
  ttl: number;
}

export class WsConnectionRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async saveConnection(connectionId: string, userId: string, role: Role): Promise<void> {
    const now = new Date().toISOString();
    const ttl = Math.floor(Date.now() / 1000) + 7200;

    await Promise.all([
      this.docClient.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            ...Keys.wsConnection(connectionId),
            entityRecordType: 'WS_CONNECTION',
            connectionId,
            userId,
            role,
            connectedAt: now,
            ttl
          }
        })
      ),
      this.docClient.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            ...Keys.userWsConnection(userId, connectionId),
            entityRecordType: 'USER_WS_CONNECTION',
            connectionId,
            userId,
            role,
            connectedAt: now,
            ttl
          }
        })
      )
    ]);
  }

  async deleteConnection(connectionId: string): Promise<void> {
    const lookup = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.wsConnection(connectionId)
      })
    );

    const userId = lookup.Item?.userId as string | undefined;
    await this.docClient.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: Keys.wsConnection(connectionId)
      })
    );
    if (userId) {
      await this.docClient.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: Keys.userWsConnection(userId, connectionId)
        })
      );
    }
  }

  async listConnectionsForUser(userId: string): Promise<WsConnectionRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `USER#${userId}`,
          ':prefix': 'WSCONN#'
        }
      })
    );
    return (res.Items ?? []) as WsConnectionRecord[];
  }
}
