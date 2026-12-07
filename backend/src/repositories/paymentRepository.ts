import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { NotFoundError } from '../shared/errors.js';
import type { PaymentOrder, PaymentStatus, SubscriptionRecord } from '../types/domain.js';
import { Keys } from './keys.js';

export interface PaymentUpdateExtra {
  paymentId?: string | undefined;
  paymentMethod?: string | undefined;
  refundId?: string | undefined;
  failureReason?: string | undefined;
  activatedAt?: string | undefined;
  expiresAt?: string | undefined;
}

function buildUpdateParts(status: PaymentStatus, extra: PaymentUpdateExtra, updatedAt: string) {
  const setClauses = ['#status = :status', '#updatedAt = :updatedAt'];
  const names: Record<string, string> = { '#status': 'status', '#updatedAt': 'updatedAt' };
  const values: Record<string, unknown> = { ':status': status, ':updatedAt': updatedAt };

  const optionalFields: Array<[keyof PaymentUpdateExtra, string]> = [
    ['paymentId', 'paymentId'],
    ['paymentMethod', 'paymentMethod'],
    ['refundId', 'refundId'],
    ['failureReason', 'failureReason'],
    ['activatedAt', 'activatedAt'],
    ['expiresAt', 'expiresAt']
  ];
  for (const [key, attr] of optionalFields) {
    if (extra[key] !== undefined) {
      names[`#${attr}`] = attr;
      values[`:${attr}`] = extra[key];
      setClauses.push(`#${attr} = :${attr}`);
    }
  }
  return {
    UpdateExpression: `SET ${setClauses.join(', ')}`,
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values
  };
}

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

    if (order.transactionId) {
      transactItems.push(
        {
          Put: {
            TableName: this.tableName,
            Item: {
              ...Keys.userPaymentHistory(order.userId, order.createdAt, order.transactionId),
              entityRecordType: 'PAYMENT_HISTORY',
              ...order
            },
            ConditionExpression: 'attribute_not_exists(PK) OR attribute_not_exists(SK)'
          }
        },
        {
          Put: {
            TableName: this.tableName,
            Item: {
              ...Keys.paymentTransactionLookup(order.transactionId),
              entityRecordType: 'PAYMENT_TXN_LOOKUP',
              orderId: order.orderId,
              userId: order.userId
            },
            ConditionExpression: 'attribute_not_exists(PK)'
          }
        }
      );
    }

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

  async getPaymentByAnyId(id: string): Promise<PaymentOrder | null> {
    const byOrder = await this.getOrderById(id);
    if (byOrder) return byOrder;

    const lookup = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.paymentTransactionLookup(id)
      })
    );
    const mappedOrderId = lookup.Item?.orderId as string | undefined;
    if (!mappedOrderId) return null;
    return this.getOrderById(mappedOrderId);
  }

  async updateOrderState(
    orderId: string,
    status: PaymentStatus,
    extra: PaymentUpdateExtra = {}
  ): Promise<PaymentOrder> {
    const now = new Date().toISOString();
    const parts = buildUpdateParts(status, extra, now);
    const existing = await this.getOrderById(orderId);

    if (existing?.transactionId) {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: Keys.paymentOrder(orderId),
                ConditionExpression: 'attribute_exists(PK)',
                ...parts
              }
            },
            {
              Update: {
                TableName: this.tableName,
                Key: Keys.userPaymentHistory(existing.userId, existing.createdAt, existing.transactionId),
                ConditionExpression: 'attribute_exists(PK)',
                ...parts
              }
            }
          ]
        })
      );
      const refreshed = await this.getOrderById(orderId);
      if (!refreshed) throw new NotFoundError('Payment order not found.');
      return refreshed;
    }

    const res = await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.paymentOrder(orderId),
        ...parts,
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW'
      })
    );
    if (!res.Attributes) {
      throw new NotFoundError('Payment order not found.');
    }
    return res.Attributes as PaymentOrder;
  }

  /**
   * Atomically updates payment state, prevents duplicate activation via lock item,
   * and activates or extends the user's subscription in one DynamoDB transaction.
   */
  async completePaymentAndActivateSubscription(params: {
    order: PaymentOrder;
    status: PaymentStatus;
    paymentId: string;
    paymentMethod?: string | undefined;
    subscription?: SubscriptionRecord | undefined;
  }): Promise<{ order: PaymentOrder; subscription?: SubscriptionRecord | undefined; alreadyProcessed: boolean }> {
    const now = new Date().toISOString();
    const extra: PaymentUpdateExtra = {
      paymentId: params.paymentId,
      ...(params.paymentMethod ? { paymentMethod: params.paymentMethod } : {}),
      ...(params.subscription
        ? {
            activatedAt: params.subscription.activatedAt,
            expiresAt: params.subscription.expiresAt
          }
        : {})
    };
    const parts = buildUpdateParts(params.status, extra, now);

    const transactItems: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']> = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            ...Keys.paymentVerifyLock(params.order.orderId),
            entityRecordType: 'PAYMENT_VERIFY_LOCK',
            paymentId: params.paymentId,
            processedAt: now
          },
          ConditionExpression: 'attribute_not_exists(PK)'
        }
      },
      {
        Update: {
          TableName: this.tableName,
          Key: Keys.paymentOrder(params.order.orderId),
          ConditionExpression: 'attribute_exists(PK)',
          ...parts
        }
      }
    ];

    if (params.order.transactionId) {
      transactItems.push({
        Update: {
          TableName: this.tableName,
          Key: Keys.userPaymentHistory(
            params.order.userId,
            params.order.createdAt,
            params.order.transactionId
          ),
          ConditionExpression: 'attribute_exists(PK)',
          ...parts
        }
      });
    }

    if (params.subscription) {
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            ...Keys.userSubscription(params.order.userId),
            entityRecordType: 'SUBSCRIPTION',
            ...params.subscription
          }
        }
      });
    }

    try {
      await this.docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
      const updated = await this.getOrderById(params.order.orderId);
      return {
        order: updated ?? { ...params.order, ...extra, status: params.status, updatedAt: now },
        subscription: params.subscription,
        alreadyProcessed: false
      };
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        (err as { name?: string }).name === 'TransactionCanceledException'
      ) {
        const currentOrder = (await this.getOrderById(params.order.orderId)) ?? params.order;
        const currentSub = await this.getSubscriptionByUser(params.order.userId);
        return {
          order: currentOrder,
          subscription: currentSub ?? undefined,
          alreadyProcessed: true
        };
      }
      throw err;
    }
  }

  async listPaymentsByUser(
    userId: string,
    options: {
      status?: PaymentStatus | undefined;
      limit: number;
      exclusiveStartKey?: Record<string, unknown> | undefined;
    }
  ): Promise<{ items: PaymentOrder[]; lastEvaluatedKey?: Record<string, unknown> }> {
    if (!options.status) {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
          ExpressionAttributeValues: {
            ':pk': `USER#${userId}`,
            ':prefix': 'PAYMENT#'
          },
          ScanIndexForward: false,
          Limit: options.limit,
          ExclusiveStartKey: options.exclusiveStartKey
        })
      );
      return {
        items: (res.Items ?? []) as PaymentOrder[],
        ...(res.LastEvaluatedKey ? { lastEvaluatedKey: res.LastEvaluatedKey } : {})
      };
    }

    const filterValues: Record<string, unknown> = {
      ':pk': `USER#${userId}`,
      ':prefix': 'PAYMENT#'
    };
    let filterExpression = '#status = :status';
    if (options.status === 'SUCCESS') {
      filterValues[':s1'] = 'SUCCESS';
      filterValues[':s2'] = 'PAID';
      filterExpression = '#status IN (:s1, :s2)';
    } else {
      filterValues[':status'] = options.status;
    }

    const collected: PaymentOrder[] = [];
    let cursor = options.exclusiveStartKey;
    do {
      const res = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
          FilterExpression: filterExpression,
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: filterValues,
          ScanIndexForward: false,
          ExclusiveStartKey: cursor
        })
      );
      collected.push(...((res.Items ?? []) as PaymentOrder[]));
      cursor = res.LastEvaluatedKey;
    } while (cursor && collected.length < options.limit);

    return {
      items: collected.slice(0, options.limit),
      ...(cursor ? { lastEvaluatedKey: cursor } : {})
    };
  }

  async getSubscriptionByUser(userId: string): Promise<SubscriptionRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.userSubscription(userId)
      })
    );
    if (!res.Item) return null;
    const sub = res.Item as SubscriptionRecord;
    const effectiveStatus = Date.parse(sub.expiresAt) > Date.now() ? 'ACTIVE' : 'EXPIRED';
    return { ...sub, status: effectiveStatus };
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
      if (
        err &&
        typeof err === 'object' &&
        (err as { name?: string }).name === 'ConditionalCheckFailedException'
      ) {
        return false;
      }
      throw err;
    }
  }
}
