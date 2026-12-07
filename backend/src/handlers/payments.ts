import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import { assertPermission } from '../auth/rbac.js';
import { AuditRepository } from '../repositories/auditRepository.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { PaymentRepository } from '../repositories/paymentRepository.js';
import { UserRepository } from '../repositories/userRepository.js';
import { PaymentService, type PaymentRepoLike } from '../services/paymentService.js';
import {
  loadRazorpayTestCredentials,
  type RazorpayCredentials
} from '../services/razorpaySecrets.js';
import { RazorpayService } from '../services/razorpayService.js';
import { getEnv } from '../shared/env.js';
import { NotFoundError } from '../shared/errors.js';
import { decodeCursor, encodeCursor } from '../shared/pagination.js';
import { jsonSuccess } from '../shared/response.js';
import {
  cancelPaymentSchema,
  createPaymentOrderSchema,
  paymentHistoryQuerySchema,
  refundPaymentSchema,
  verifyPaymentSchema
} from '../validation/documentAndPaymentSchemas.js';
import { parseJsonBody, withHttpErrorBoundary } from './httpUtils.js';

export interface PaymentsHandlerDeps {
  getSecrets: () => Promise<RazorpayCredentials>;
  fetchImpl: typeof fetch;
  paymentRepo: PaymentRepoLike;
  userRepo: Pick<UserRepository, 'getUserById'>;
  auditRepo: Pick<AuditRepository, 'recordEvent'>;
  jwtVerifier: JwtVerifier;
}

export function createPaymentsHandler(deps: PaymentsHandlerDeps) {
  const razorpayService = new RazorpayService(deps.fetchImpl);
  const paymentService = new PaymentService(
    deps.getSecrets,
    razorpayService,
    deps.paymentRepo,
    deps.auditRepo
  );

  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const env = getEnv();
    return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;

      // Public webhook verified strictly via raw-body HMAC-SHA256 signature
      if (method === 'POST' && path.endsWith('/payments/webhook')) {
        const sig =
          event.headers['x-razorpay-signature'] ?? event.headers['X-Razorpay-Signature'];
        const rawBody = event.body
          ? event.isBase64Encoded
            ? Buffer.from(event.body, 'base64').toString('utf8')
            : event.body
          : '';
        const eventId =
          event.headers['x-razorpay-event-id'] ?? event.headers['X-Razorpay-Event-Id'];
        const result = await paymentService.handleWebhook(rawBody, sig, eventId);
        return jsonSuccess(result, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);

      if (method === 'GET' && path.endsWith('/subscriptions/plans')) {
        return jsonSuccess(paymentService.listPlans(), { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'GET' && path.endsWith('/subscriptions/current')) {
        assertPermission(actor, 'payment:manage');
        const sub = await paymentService.getCurrentSubscription(actor.userId);
        return jsonSuccess(sub, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      assertPermission(actor, 'payment:manage');

      if (
        method === 'POST' &&
        (path.endsWith('/payments/orders') || path.endsWith('/payments/create-order'))
      ) {
        const input = createPaymentOrderSchema.parse(parseJsonBody(event));
        const idempotencyKey =
          event.headers['idempotency-key'] ?? event.headers['Idempotency-Key'];
        const result = await paymentService.createOrder(actor, input, idempotencyKey, requestId);
        return jsonSuccess(
          result.order,
          { requestId },
          result.reused ? 200 : 201,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      if (method === 'POST' && path.endsWith('/payments/verify')) {
        const input = verifyPaymentSchema.parse(parseJsonBody(event));
        const verified = await paymentService.verifyPayment(actor, input, requestId);
        return jsonSuccess(
          {
            ...verified.order,
            subscription: verified.subscription,
            alreadyVerified: verified.alreadyVerified
          },
          { requestId },
          200,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      if (method === 'POST' && path.endsWith('/payments/cancel')) {
        const input = cancelPaymentSchema.parse(parseJsonBody(event));
        const updated = await paymentService.recordCancelOrFailure(actor, input, requestId);
        return jsonSuccess(updated, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'GET' && path.endsWith('/payments/history')) {
        const query = paymentHistoryQuerySchema.parse(event.queryStringParameters ?? {});
        const exclusiveStartKey = query.cursor
          ? decodeCursor(query.cursor, env.CURSOR_SIGNING_SALT)
          : undefined;
        const result = await paymentService.listHistory(actor, {
          status: query.status,
          limit: query.limit,
          exclusiveStartKey
        });
        return jsonSuccess(
          result.items,
          {
            requestId,
            ...(result.lastEvaluatedKey
              ? { nextCursor: encodeCursor(result.lastEvaluatedKey, env.CURSOR_SIGNING_SALT) }
              : {})
          },
          200,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      if (method === 'GET' && path.includes('/payments/')) {
        const match = /\/payments\/([^/]+)$/.exec(path);
        const paymentIdParam = event.pathParameters?.paymentId ?? match?.[1];
        if (!paymentIdParam || paymentIdParam === 'history') {
          throw new NotFoundError('Payment transaction ID is required.');
        }
        const detail = await paymentService.getPaymentDetail(actor, paymentIdParam);
        return jsonSuccess(detail, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/payments/refunds')) {
        const input = refundPaymentSchema.parse(parseJsonBody(event));
        const updated = await paymentService.refundPayment(actor, input, requestId);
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
