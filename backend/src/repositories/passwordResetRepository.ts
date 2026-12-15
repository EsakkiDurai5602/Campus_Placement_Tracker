import {
  DeleteCommand,
  GetCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { TooManyRequestsError, UnauthorizedError } from '../shared/errors.js';
import { Keys } from './keys.js';

export type PasswordResetStatus = 'PENDING' | 'VERIFIED' | 'CONSUMING';
export type PasswordResetDeliveryMode = 'SES' | 'COGNITO_FORGOT_PASSWORD';

export interface PasswordResetRecord {
  otpHash?: string;
  deliveryMode?: PasswordResetDeliveryMode;
  encryptedOtp?: string;
  status: PasswordResetStatus;
  attempts: number;
  sentAt: number;
  expiresAt: number;
  ttl: number;
  resetTokenHash?: string;
  resetExpiresAt?: number;
}

export interface PasswordResetStore {
  get(emailHash: string): Promise<PasswordResetRecord | null>;
  saveOtp(input: {
    emailHash: string;
    otpHash: string;
    now: number;
    expiresAt: number;
    cooldownBefore: number;
  }): Promise<void>;
  markCognitoDelivery?(emailHash: string, otpHash: string): Promise<void>;
  incrementAttempts(emailHash: string, now: number, maxAttempts: number): Promise<void>;
  markVerified(input: {
    emailHash: string;
    otpHash: string;
    resetTokenHash: string;
    now: number;
    resetExpiresAt: number;
    maxAttempts: number;
    cognitoFallback?: boolean;
    encryptedOtp?: string;
  }): Promise<void>;
  claimReset(input: {
    emailHash: string;
    resetTokenHash: string;
    now: number;
  }): Promise<void>;
  releaseReset(emailHash: string, resetTokenHash: string, now: number): Promise<void>;
  deletePending(emailHash: string, otpHash: string): Promise<void>;
  deleteConsumed(emailHash: string, resetTokenHash: string): Promise<void>;
}

function isConditionalFailure(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: string }).name === 'ConditionalCheckFailedException'
  );
}

export class PasswordResetRepository implements PasswordResetStore {
  constructor(
    private readonly docClient: Pick<DynamoDBDocumentClient, 'send'>,
    private readonly tableName: string
  ) {}

  async get(emailHash: string): Promise<PasswordResetRecord | null> {
    const result = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.passwordReset(emailHash),
        ConsistentRead: true
      })
    );
    return result.Item ? (result.Item as PasswordResetRecord) : null;
  }

  async saveOtp(input: {
    emailHash: string;
    otpHash: string;
    now: number;
    expiresAt: number;
    cooldownBefore: number;
  }): Promise<void> {
    try {
      await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.passwordReset(input.emailHash),
          UpdateExpression:
            'SET #otpHash = :otpHash, #status = :pending, #attempts = :zero, #sentAt = :now, #expiresAt = :expiresAt, #ttl = :expiresAt, #deliveryMode = :ses REMOVE #resetTokenHash, #resetExpiresAt, #encryptedOtp',
          ConditionExpression:
            'attribute_not_exists(#sentAt) OR (#sentAt <= :cooldownBefore AND #status <> :consuming)',
          ExpressionAttributeNames: {
            '#otpHash': 'otpHash',
            '#status': 'status',
            '#attempts': 'attempts',
            '#sentAt': 'sentAt',
            '#expiresAt': 'expiresAt',
            '#ttl': 'ttl',
            '#deliveryMode': 'deliveryMode',
            '#resetTokenHash': 'resetTokenHash',
            '#resetExpiresAt': 'resetExpiresAt',
            '#encryptedOtp': 'encryptedOtp'
          },
          ExpressionAttributeValues: {
            ':otpHash': input.otpHash,
            ':pending': 'PENDING',
            ':consuming': 'CONSUMING',
            ':ses': 'SES',
            ':zero': 0,
            ':now': input.now,
            ':expiresAt': input.expiresAt,
            ':cooldownBefore': input.cooldownBefore
          }
        })
      );
    } catch (error) {
      if (isConditionalFailure(error)) {
        throw new TooManyRequestsError('A reset code was sent recently. Please wait before requesting another.');
      }
      throw error;
    }
  }

  async markCognitoDelivery(emailHash: string, otpHash: string): Promise<void> {
    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.passwordReset(emailHash),
        UpdateExpression: 'SET #deliveryMode = :cognito REMOVE #otpHash',
        ConditionExpression: '#status = :pending AND #otpHash = :otpHash',
        ExpressionAttributeNames: {
          '#deliveryMode': 'deliveryMode',
          '#status': 'status',
          '#otpHash': 'otpHash'
        },
        ExpressionAttributeValues: {
          ':cognito': 'COGNITO_FORGOT_PASSWORD',
          ':pending': 'PENDING',
          ':otpHash': otpHash
        }
      })
    );
  }

  async incrementAttempts(emailHash: string, now: number, maxAttempts: number): Promise<void> {
    try {
      await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.passwordReset(emailHash),
          UpdateExpression: 'SET #attempts = #attempts + :one',
          ConditionExpression:
            '#status = :pending AND #expiresAt > :now AND #attempts < :maxAttempts',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#attempts': 'attempts',
            '#expiresAt': 'expiresAt'
          },
          ExpressionAttributeValues: {
            ':one': 1,
            ':pending': 'PENDING',
            ':now': now,
            ':maxAttempts': maxAttempts
          }
        })
      );
    } catch (error) {
      if (isConditionalFailure(error)) {
        throw new UnauthorizedError('Invalid or expired reset code.');
      }
      throw error;
    }
  }

  async markVerified(input: {
    emailHash: string;
    otpHash: string;
    resetTokenHash: string;
    now: number;
    resetExpiresAt: number;
    maxAttempts: number;
    cognitoFallback?: boolean;
    encryptedOtp?: string;
  }): Promise<void> {
    try {
      if (input.cognitoFallback) {
        await this.docClient.send(
          new UpdateCommand({
            TableName: this.tableName,
            Key: Keys.passwordReset(input.emailHash),
            UpdateExpression:
              'SET #status = :verified, #resetTokenHash = :resetTokenHash, #resetExpiresAt = :resetExpiresAt, #ttl = :resetExpiresAt, #encryptedOtp = :encryptedOtp REMOVE #otpHash',
            ConditionExpression:
              '#status = :pending AND #deliveryMode = :cognito AND #expiresAt > :now AND #attempts < :maxAttempts',
            ExpressionAttributeNames: {
              '#status': 'status',
              '#resetTokenHash': 'resetTokenHash',
              '#resetExpiresAt': 'resetExpiresAt',
              '#ttl': 'ttl',
              '#encryptedOtp': 'encryptedOtp',
              '#otpHash': 'otpHash',
              '#deliveryMode': 'deliveryMode',
              '#expiresAt': 'expiresAt',
              '#attempts': 'attempts'
            },
            ExpressionAttributeValues: {
              ':verified': 'VERIFIED',
              ':pending': 'PENDING',
              ':cognito': 'COGNITO_FORGOT_PASSWORD',
              ':resetTokenHash': input.resetTokenHash,
              ':resetExpiresAt': input.resetExpiresAt,
              ':encryptedOtp': input.encryptedOtp ?? '',
              ':now': input.now,
              ':maxAttempts': input.maxAttempts
            }
          })
        );
        return;
      }

      await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.passwordReset(input.emailHash),
          UpdateExpression:
            'SET #status = :verified, #resetTokenHash = :resetTokenHash, #resetExpiresAt = :resetExpiresAt, #ttl = :resetExpiresAt REMOVE #otpHash, #encryptedOtp',
          ConditionExpression:
            '#status = :pending AND #otpHash = :otpHash AND #expiresAt > :now AND #attempts < :maxAttempts',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#resetTokenHash': 'resetTokenHash',
            '#resetExpiresAt': 'resetExpiresAt',
            '#ttl': 'ttl',
            '#otpHash': 'otpHash',
            '#encryptedOtp': 'encryptedOtp',
            '#expiresAt': 'expiresAt',
            '#attempts': 'attempts'
          },
          ExpressionAttributeValues: {
            ':verified': 'VERIFIED',
            ':pending': 'PENDING',
            ':otpHash': input.otpHash,
            ':resetTokenHash': input.resetTokenHash,
            ':resetExpiresAt': input.resetExpiresAt,
            ':now': input.now,
            ':maxAttempts': input.maxAttempts
          }
        })
      );
    } catch (error) {
      if (isConditionalFailure(error)) {
        throw new UnauthorizedError('Invalid or expired reset code.');
      }
      throw error;
    }
  }

  async claimReset(input: {
    emailHash: string;
    resetTokenHash: string;
    now: number;
  }): Promise<void> {
    try {
      await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.passwordReset(input.emailHash),
          UpdateExpression: 'SET #status = :consuming',
          ConditionExpression:
            '#status = :verified AND #resetTokenHash = :resetTokenHash AND #resetExpiresAt > :now',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#resetTokenHash': 'resetTokenHash',
            '#resetExpiresAt': 'resetExpiresAt'
          },
          ExpressionAttributeValues: {
            ':consuming': 'CONSUMING',
            ':verified': 'VERIFIED',
            ':resetTokenHash': input.resetTokenHash,
            ':now': input.now
          }
        })
      );
    } catch (error) {
      if (isConditionalFailure(error)) {
        throw new UnauthorizedError('Invalid or expired password reset session.');
      }
      throw error;
    }
  }

  async releaseReset(emailHash: string, resetTokenHash: string, now: number): Promise<void> {
    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.passwordReset(emailHash),
        UpdateExpression: 'SET #status = :verified',
        ConditionExpression:
          '#status = :consuming AND #resetTokenHash = :resetTokenHash AND #resetExpiresAt > :now',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#resetTokenHash': 'resetTokenHash',
          '#resetExpiresAt': 'resetExpiresAt'
        },
        ExpressionAttributeValues: {
          ':verified': 'VERIFIED',
          ':consuming': 'CONSUMING',
          ':resetTokenHash': resetTokenHash,
          ':now': now
        }
      })
    );
  }

  async deletePending(emailHash: string, otpHash: string): Promise<void> {
    try {
      await this.docClient.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: Keys.passwordReset(emailHash),
          ConditionExpression: '#status = :pending AND #otpHash = :otpHash',
          ExpressionAttributeNames: { '#status': 'status', '#otpHash': 'otpHash' },
          ExpressionAttributeValues: { ':pending': 'PENDING', ':otpHash': otpHash }
        })
      );
    } catch (error) {
      if (!isConditionalFailure(error)) throw error;
    }
  }

  async deleteConsumed(emailHash: string, resetTokenHash: string): Promise<void> {
    try {
      await this.docClient.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: Keys.passwordReset(emailHash),
          ConditionExpression:
            '#status = :consuming AND #resetTokenHash = :resetTokenHash',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#resetTokenHash': 'resetTokenHash'
          },
          ExpressionAttributeValues: {
            ':consuming': 'CONSUMING',
            ':resetTokenHash': resetTokenHash
          }
        })
      );
    } catch (error) {
      if (!isConditionalFailure(error)) throw error;
    }
  }
}
