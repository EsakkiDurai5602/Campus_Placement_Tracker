import {
  GetCommand,
  PutCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { NotFoundError } from '../shared/errors.js';
import type { DocumentRecord } from '../types/domain.js';
import { Keys } from './keys.js';

export class DocumentRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async saveDocument(doc: DocumentRecord): Promise<DocumentRecord> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...Keys.documentMeta(doc.documentId),
          entityRecordType: 'DOCUMENT',
          ...doc
        },
        ConditionExpression: 'attribute_not_exists(PK)'
      })
    );
    return doc;
  }

  async getDocumentById(documentId: string): Promise<DocumentRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.documentMeta(documentId)
      })
    );
    return res.Item ? (res.Item as DocumentRecord) : null;
  }

  async markDocumentCompleted(
    documentId: string,
    actualSizeBytes: number,
    actualContentType: string,
    sha256?: string
  ): Promise<DocumentRecord> {
    const now = new Date().toISOString();
    const res = await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.documentMeta(documentId),
        UpdateExpression:
          'SET #status = :ready, #sizeBytes = :sz, #contentType = :ct, #updatedAt = :updatedAt' +
          (sha256 ? ', #sha256 = :sha' : ''),
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#sizeBytes': 'sizeBytes',
          '#contentType': 'contentType',
          '#updatedAt': 'updatedAt',
          ...(sha256 ? { '#sha256': 'sha256' } : {})
        },
        ExpressionAttributeValues: {
          ':ready': 'READY',
          ':sz': actualSizeBytes,
          ':ct': actualContentType,
          ':updatedAt': now,
          ...(sha256 ? { ':sha': sha256 } : {})
        },
        ReturnValues: 'ALL_NEW'
      })
    );
    if (!res.Attributes) {
      throw new NotFoundError('Document not found.');
    }
    return res.Attributes as DocumentRecord;
  }

  async linkRelatedEntity(
    documentId: string,
    ownerUserId: string,
    relatedEntityId: string
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.documentMeta(documentId),
        UpdateExpression: 'SET #rel = :rel, #updatedAt = :updatedAt',
        ConditionExpression: 'attribute_exists(PK) AND #owner = :owner',
        ExpressionAttributeNames: {
          '#rel': 'relatedEntityId',
          '#updatedAt': 'updatedAt',
          '#owner': 'ownerUserId'
        },
        ExpressionAttributeValues: {
          ':rel': relatedEntityId,
          ':updatedAt': now,
          ':owner': ownerUserId
        }
      })
    );
  }
}
