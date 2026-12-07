import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import { assertPermission } from '../auth/rbac.js';
import { AuditRepository } from '../repositories/auditRepository.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { PaymentRepository } from '../repositories/paymentRepository.js';
import { UserRepository } from '../repositories/userRepository.js';
import {
  loadRazorpayTestCredentials,
  type RazorpayCredentials
} from '../services/razorpaySecrets.js';
import { getEnv } from '../shared/env.js';
import {
  AppError,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError
} from '../shared/errors.js';
import { jsonSuccess } from '../shared/response.js';
import type { PaymentOrder } from '../types/domain.js';
import {
  createPaymentOrderSchema,
  refundPaymentSchema,
  verifyPaymentSchema
} from '../validation/documentAndPaymentSchemas.js';
import { parseJsonBody, withHttpErrorBoundary } from './httpUtils.js';

export interface PaymentsHandlerDeps {
  getSecrets: () => Promise<RazorpayCredentials>;
  fetchImpl: typeof fetch;
  paymentRepo: Pick<
    PaymentRepository,
    'getIdempotentOrder' | 'saveOrder' | 'getOrderById' | 'updateOrderState' | 'claimWebhookEvent'
  >;
  userRepo: Pick<UserRepository, 'getUserById'>;
  auditRepo: Pick<AuditRepository, 'recordEvent'>;
  jwtVerifier: JwtVerifier;
}

function constantTimeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex.toLowerCase(), 'utf8');
  const b = Buffer.from(bHex.toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createPaymentsHandler(deps: PaymentsHandlerDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const env = getEnv();
    return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;

      // Public webhook verified strictly via raw-body HMAC signature
      if (method === 'POST' && path.endsWith('/payments/webhook')) {
        const secrets = await deps.getSecrets();
        const sig =
          event.headers['x-razorpay-signature'] ?? event.headers['X-Razorpay-Signature'];
        if (!sig || !event.body) {
          throw new UnauthorizedError('Missing Razorpay webhook signature or body.');
        }
        const rawBody = event.isBase64Encoded
          ? Buffer.from(event.body, 'base64').toString('utf8')
          : event.body;

        const expectedSig = createHmac('sha256', secrets.webhookSecret)
          .update(rawBody)
          .digest('hex');
        if (!constantTimeHexEqual(sig, expectedSig)) {
          throw new UnauthorizedError('Invalid webhook signature.');
        }

        const eventId =
          event.headers['x-razorpay-event-id'] ??
          event.headers['X-Razorpay-Event-Id'] ??
          randomUUID();
        const claimed = await deps.paymentRepo.claimWebhookEvent(eventId);
        if (!claimed) {
          return jsonSuccess({ processed: true, duplicate: true }, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
        }

        const payload = JSON.parse(rawBody) as {
          event?: string;
          payload?: { payment?: { entity?: { id?: string; order_id?: string } } };
        };
        const orderId = payload.payload?.payment?.entity?.order_id;
        const paymentId = payload.payload?.payment?.entity?.id;
        if (orderId) {
          if (payload.event === 'payment.captured') {
            await deps.paymentRepo.updateOrderState(orderId, 'PAID', {
              ...(paymentId ? { paymentId } : {})
            });
          } else if (payload.event === 'payment.failed') {
            await deps.paymentRepo.updateOrderState(orderId, 'FAILED', {
              ...(paymentId ? { paymentId } : {}),
              failureReason: 'Webhook payment.failed'
            });
          }
        }

        return jsonSuccess({ processed: true, duplicate: false }, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);
      assertPermission(actor, 'payment:manage');

      if (method === 'POST' && path.endsWith('/payments/orders')) {
        const input = createPaymentOrderSchema.parse(parseJsonBody(event));
        const secrets = await deps.getSecrets();
        if (!secrets.keyId.startsWith('rzp_test_')) {
          throw new AppError('PAYMENT_LIVE_FORBIDDEN', 'Only Razorpay test keys are allowed.', 500);
        }

        const idempotencyKey =
          event.headers['idempotency-key'] ?? event.headers['Idempotency-Key'];
        if (idempotencyKey) {
          const existing = await deps.paymentRepo.getIdempotentOrder(idempotencyKey);
          if (existing) {
            return jsonSuccess(
              { ...existing, razorpayKeyId: secrets.keyId, mode: 'TEST' },
              { requestId },
              200,
              origin,
              env.ALLOWED_WEB_ORIGINS
            );
          }
        }

        const authHeader = Buffer.from(`${secrets.keyId}:${secrets.keySecret}`).toString('base64');
        const rzpRes = await deps.fetchImpl('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            amount: input.amountPaise,
            currency: input.currency,
            receipt: `pt_${requestId.slice(0, 32)}`,
            notes: { purpose: input.purpose, userId: actor.userId }
          })
        });
        if (!rzpRes.ok) {
          throw new AppError('PAYMENT_PROVIDER_ERROR', 'Razorpay test order creation failed.', 502);
        }
        const rzpOrder = (await rzpRes.json()) as { id: string; amount: number; currency: string };
        const now = new Date().toISOString();
        const order: PaymentOrder = {
          orderId: rzpOrder.id,
          userId: actor.userId,
          amountPaise: rzpOrder.amount,
          currency: rzpOrder.currency,
          purpose: input.purpose,
          status: 'CREATED',
          ...(idempotencyKey ? { idempotencyKey } : {}),
          createdAt: now,
          updatedAt: now
        };
        await deps.paymentRepo.saveOrder(order);

        return jsonSuccess(
          { ...order, razorpayKeyId: secrets.keyId, mode: 'TEST' },
          { requestId },
          201,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      if (method === 'POST' && path.endsWith('/payments/verify')) {
        const input = verifyPaymentSchema.parse(parseJsonBody(event));
        const secrets = await deps.getSecrets();
        const order = await deps.paymentRepo.getOrderById(input.orderId);
        if (!order) {
          throw new NotFoundError('Payment order not found.');
        }
        if (order.userId !== actor.userId && actor.role !== 'TPO') {
          throw new ForbiddenError();
        }
        if (order.amountPaise !== input.amountPaise || order.currency !== input.currency) {
          throw new BadRequestError('Payment amount or currency mismatch.');
        }

        const expected = createHmac('sha256', secrets.keySecret)
          .update(`${input.orderId}|${input.paymentId}`)
          .digest('hex');

        if (!constantTimeHexEqual(input.signature, expected)) {
          await deps.paymentRepo.updateOrderState(order.orderId, 'FAILED', {
            paymentId: input.paymentId,
            failureReason: 'Invalid signature'
          });
          throw new UnauthorizedError('Payment signature verification failed.');
        }

        const updated = await deps.paymentRepo.updateOrderState(order.orderId, 'PAID', {
          paymentId: input.paymentId
        });
        await deps.auditRepo.recordEvent({
          eventId: randomUUID(),
          actorUserId: actor.userId,
          actorRole: actor.role,
          action: 'PAYMENT_VERIFIED_TEST',
          entityType: 'PAYMENT',
          entityId: order.orderId,
          timestamp: new Date().toISOString(),
          requestId,
          outcome: 'SUCCESS',
          diff: { amountPaise: order.amountPaise, status: 'PAID' }
        });
        return jsonSuccess(updated, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/payments/refunds')) {
        const input = refundPaymentSchema.parse(parseJsonBody(event));
        const secrets = await deps.getSecrets();
        const order = await deps.paymentRepo.getOrderById(input.orderId);
        if (!order) {
          throw new NotFoundError('Payment order not found.');
        }
        if (order.userId !== actor.userId && actor.role !== 'TPO') {
          throw new ForbiddenError();
        }
        if (!order.paymentId || order.status !== 'PAID') {
          throw new BadRequestError('Only paid orders with a paymentId can be refunded.');
        }

        const authHeader = Buffer.from(`${secrets.keyId}:${secrets.keySecret}`).toString('base64');
        const refundRes = await deps.fetchImpl(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(order.paymentId)}/refund`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${authHeader}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              amount: order.amountPaise,
              notes: { reason: input.reason ?? 'Assessment test refund' }
            })
          }
        );
        if (!refundRes.ok) {
          throw new AppError('PAYMENT_PROVIDER_ERROR', 'Razorpay test refund failed.', 502);
        }
        const rzpRefund = (await refundRes.json()) as { id: string; status?: string };
        const finalStatus = rzpRefund.status === 'processed' ? 'REFUNDED' : 'REFUND_PENDING';
        const updated = await deps.paymentRepo.updateOrderState(order.orderId, finalStatus, {
          refundId: rzpRefund.id
        });
        await deps.auditRepo.recordEvent({
          eventId: randomUUID(),
          actorUserId: actor.userId,
          actorRole: actor.role,
          action: 'PAYMENT_REFUND_TEST',
          entityType: 'PAYMENT',
          entityId: order.orderId,
          timestamp: new Date().toISOString(),
          requestId,
          outcome: 'SUCCESS',
          diff: { refundId: rzpRefund.id, status: finalStatus }
        });

        return jsonSuccess(updated, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      throw new NotFoundError('Route not found.');
    });
  };
}

let defaultHandler: ReturnType<typeof createPaymentsHandler> | null = null;

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!defaultHandler) {
    const env = getEnv();
    const docClient = getDynamoDocClient(env.AWS_REGION);
    defaultHandler = createPaymentsHandler({
      getSecrets: () =>
        loadRazorpayTestCredentials(env.AWS_REGION, env.PAYMENT_SECRET_ARN, undefined, {
          keyId: env.RAZORPAY_KEY_ID,
          keySecret: env.RAZORPAY_KEY_SECRET,
          webhookSecret: env.RAZORPAY_WEBHOOK_SECRET
        }),
      fetchImpl: fetch,
      paymentRepo: new PaymentRepository(docClient, env.DYNAMODB_TABLE_NAME),
      userRepo: new UserRepository(docClient, env.DYNAMODB_TABLE_NAME),
      auditRepo: new AuditRepository(docClient, env.DYNAMODB_TABLE_NAME),
      jwtVerifier: createCognitoJwtVerifier({
        region: env.AWS_REGION,
        userPoolId: env.COGNITO_USER_POOL_ID,
        clientId: env.COGNITO_CLIENT_ID
      })
    });
  }
  return defaultHandler(event);
}
