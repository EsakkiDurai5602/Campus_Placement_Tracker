import { PutCommand, QueryCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { AuditEvent } from '../types/domain.js';
import type { DynamoKey } from '../shared/pagination.js';
import { Keys } from './keys.js';

export interface AuditListResult {
  items: AuditEvent[];
  lastEvaluatedKey?: DynamoKey;
}

export class AuditRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async recordEvent(event: AuditEvent): Promise<void> {
    const keyAttrs = Keys.auditEvent(
      event.entityType,
      event.entityId,
      event.timestamp,
      event.eventId
    );
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...keyAttrs,
          entityRecordType: 'AUDIT_EVENT',
          ...event
        },
        ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
      })
    );
  }

  async listAuditEvents(options: {
    limit: number;
    exclusiveStartKey?: DynamoKey;
  }): Promise<AuditListResult> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI3',
        KeyConditionExpression: 'GSI3PK = :pk',
        ExpressionAttributeValues: {
          ':pk': 'AUDIT#ALL'
        },
        ScanIndexForward: false,
        Limit: options.limit,
        ...(options.exclusiveStartKey ? { ExclusiveStartKey: options.exclusiveStartKey } : {})
      })
    );

    const items = (res.Items ?? []) as AuditEvent[];
    return {
      items,
      ...(res.LastEvaluatedKey ? { lastEvaluatedKey: res.LastEvaluatedKey as DynamoKey } : {})
    };
  }
}
