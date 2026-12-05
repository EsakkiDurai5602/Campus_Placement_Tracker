import {
  GetCommand,
  PutCommand,
  TransactWriteCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { NotFoundError } from '../shared/errors.js';
import type { PaymentOrder, PaymentStatus } from '../types/domain.js';
import { Keys } from './keys.js';

export class PaymentRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async getIdempotentOrder(idempotencyKey: string): Promise<PaymentOrder | null> {
    const idem = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.idempotency('PAYMENT', idempotencyKey)
      })
    );
    const orderId = idem.Item?.orderId as string | undefined;
    if (!orderId) return null;
    return this.getOrderById(orderId);
  }

  async saveOrder(order: PaymentOrder): Promise<PaymentOrder> {
    const ttl = Math.floor(Date.now() / 1000) + 86400;
    const transactItems: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']> = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...Keys.paymentOrder(order.orderId),
            entityRecordType: 'PAYMENT_ORDER',
            ...order
          },
          ConditionExpression: 'attribute_not_exists(PK)'
        }
      }
    ];

    if (order.idempotencyKey) {
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            ...Keys.idempotency('PAYMENT', order.idempotencyKey),
            entityRecordType: 'IDEMPOTENCY',
            orderId: order.orderId,
            ttl
          },
          ConditionExpression: 'attribute_not_exists(PK)'
        }
      });
    }

    await this.docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    return order;
  }

  async getOrderById(orderId: string): Promise<PaymentOrder | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.paymentOrder(orderId)
      })
    );
    return res.Item ? (res.Item as PaymentOrder) : null;
  }

  async updateOrderState(
    orderId: string,
    status: PaymentStatus,
    extra: { paymentId?: string; refundId?: string; failureReason?: string } = {}
  ): Promise<PaymentOrder> {
    const now = new Date().toISOString();
    const setClauses = ['#status = :status', '#updatedAt = :updatedAt'];
    const names: Record<string, string> = { '#status': 'status', '#updatedAt': 'updatedAt' };
    const values: Record<string, unknown> = { ':status': status, ':updatedAt': now };

    if (extra.paymentId !== undefined) {
      names['#paymentId'] = 'paymentId';
      values[':paymentId'] = extra.paymentId;
      setClauses.push('#paymentId = :paymentId');
    }
    if (extra.refundId !== undefined) {
      names['#refundId'] = 'refundId';
      values[':refundId'] = extra.refundId;
      setClauses.push('#refundId = :refundId');
    }
    if (extra.failureReason !== undefined) {
      names['#failureReason'] = 'failureReason';
      values[':failureReason'] = extra.failureReason;
      setClauses.push('#failureReason = :failureReason');
    }

    const res = await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.paymentOrder(orderId),
        UpdateExpression: `SET ${setClauses.join(', ')}`,
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        ReturnValues: 'ALL_NEW'
      })
    );
    if (!res.Attributes) {
      throw new NotFoundError('Payment order not found.');
    }
    return res.Attributes as PaymentOrder;
  }

  /**
   * Atomically claims a webhook event ID so duplicate deliveries are safely ignored.
   */
  async claimWebhookEvent(eventId: string): Promise<boolean> {
    const ttl = Math.floor(Date.now() / 1000) + 7 * 86400;
    try {
      await this.docClient.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            ...Keys.idempotency('RAZORPAY_WEBHOOK', eventId),
            entityRecordType: 'IDEMPOTENCY',
            claimedAt: new Date().toISOString(),
            ttl
          },
          ConditionExpression: 'attribute_not_exists(PK)'
        })
      );
      return true;
    } catch (err) {
      if (err && typeof err === 'object' && (err as { name?: string }).name === 'ConditionalCheckFailedException') {
        return false;
      }
      throw err;
    }
  }
}
