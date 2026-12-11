import { randomUUID } from 'node:crypto';
import {
  PutCommand,
  QueryCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import type { ChatMessage, Role } from '../types/domain.js';
import { Keys } from './keys.js';

function toChatMessage(item: Record<string, unknown>): ChatMessage {
  return {
    messageId: String(item.messageId),
    applicationId: String(item.applicationId),
    driveId: String(item.driveId),
    senderUserId: String(item.senderUserId),
    senderName: String(item.senderName),
    senderRole: item.senderRole as Extract<Role, 'STUDENT' | 'RECRUITER'>,
    body: String(item.body),
    createdAt: String(item.createdAt)
  };
}

export class ChatRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async sendMessage(input: {
    applicationId: string;
    driveId: string;
    senderUserId: string;
    senderName: string;
    senderRole: Extract<Role, 'STUDENT' | 'RECRUITER'>;
    body: string;
  }): Promise<ChatMessage> {
    const messageId = randomUUID();
    const createdAt = new Date().toISOString();
    const message: ChatMessage = {
      messageId,
      applicationId: input.applicationId,
      driveId: input.driveId,
      senderUserId: input.senderUserId,
      senderName: input.senderName,
      senderRole: input.senderRole,
      body: input.body,
      createdAt
    };

    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...Keys.chatMessage(input.applicationId, createdAt, messageId),
          entityRecordType: 'CHAT_MESSAGE',
          ...message
        }
      })
    );

    return message;
  }

  async listMessages(applicationId: string, limit = 100): Promise<ChatMessage[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `APPLICATION#${applicationId}`,
          ':prefix': 'CHAT#'
        },
        ScanIndexForward: false,
        Limit: limit
      })
    );
    return (res.Items ?? [])
      .map((item) => toChatMessage(item as Record<string, unknown>))
      .reverse();
  }

  async getLatestMessage(applicationId: string): Promise<ChatMessage | undefined> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `APPLICATION#${applicationId}`,
          ':prefix': 'CHAT#'
        },
        ScanIndexForward: false,
        Limit: 1
      })
    );
    const first = res.Items?.[0];
    return first ? toChatMessage(first as Record<string, unknown>) : undefined;
  }
}
