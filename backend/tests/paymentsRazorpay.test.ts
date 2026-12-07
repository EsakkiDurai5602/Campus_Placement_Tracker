import { createHmac } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { createPaymentsHandler } from '../src/handlers/payments.js';
import { loadRazorpayTestCredentials, resetRazorpaySecretsCache } from '../src/services/razorpaySecrets.js';
import { resetEnvCache } from '../src/shared/env.js';

function makeEvent(overrides: Partial<APIGatewayProxyEventV2> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: 'POST /api/v1/payments/orders',
    rawPath: '/api/v1/payments/orders',
    rawQueryString: '',
    headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' },
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-1',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: {
        method: 'POST',
        path: '/api/v1/payments/orders',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest'
      },
      requestId: 'req-pay-1',
      routeKey: 'POST /api/v1/payments/orders',
      stage: '$default',
      time: '05/Dec/2026:12:00:00 +0000',
      timeEpoch: 1796472000000
    },
    isBase64Encoded: false,
    ...overrides
  };
}

describe('Razorpay Test-Mode Payment Simulation & Webhooks', () => {
  const region = 'ap-south-1';
  const userPoolId = 'ap-south-1_TestPool1';
  const clientId = 'test-client-1';
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;
  const keyId = 'rzp_test_demo123';
  const keySecret = 'test_secret_not_real_12345';
  const webhookSecret = 'whsec_test_not_real_67890';

  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let jwks: { keys: JWK[] };

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = await exportJWK(pair.publicKey);
    jwk.kid = 'k1';
    jwk.use = 'sig';
    jwk.alg = 'RS256';
    jwks = { keys: [jwk] };
  });

  beforeEach(() => {
    resetEnvCache();
    process.env.APP_ENV = 'dev';
    process.env.AWS_REGION = region;
    process.env.DYNAMODB_TABLE_NAME = 'placetrack-dev-data';
    process.env.COGNITO_USER_POOL_ID = userPoolId;
    process.env.COGNITO_CLIENT_ID = clientId;
    process.env.ALLOWED_WEB_ORIGINS = 'http://localhost:3000';
    process.env.CURSOR_SIGNING_SALT = 'cursor-salt-test-1234567890123456';
    process.env.PAYMENT_SECRET_ARN = 'arn:aws:secretsmanager:ap-south-1:123456789012:secret:rzp-test';
  });

  const sign = (sub: string, email: string) =>
    new SignJWT({ sub, email, token_use: 'id', aud: clientId })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setExpirationTime('10m')
      .sign(privateKey);

  it('creates Razorpay test order without exposing secrets, verifies valid signature, rejects tampered signature & amount mismatch, and handles refund', async () => {
    const secretsProvider = vi.fn().mockResolvedValue({ keyId, keySecret, webhookSecret });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'order_test_001',
          amount: 10000,
          currency: 'INR',
          status: 'created'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'rfnd_test_001',
          payment_id: 'pay_test_001',
          amount: 10000,
          status: 'processed'
        })
      });

    const storedOrder = {
      orderId: 'order_test_001',
      userId: 'stu-1',
      amountPaise: 10000,
      currency: 'INR',
      purpose: 'MOCK_PORTAL_VERIFICATION_DEPOSIT',
      status: 'CREATED' as const,
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z'
    };

    const paymentRepo = {
      getIdempotentOrder: vi.fn().mockResolvedValue(null),
      saveOrder: vi.fn().mockResolvedValue(storedOrder),
      getOrderById: vi.fn().mockResolvedValue(storedOrder),
      updateOrderState: vi.fn().mockImplementation(async (_id, status, extra) => ({
        ...storedOrder,
        status,
        ...extra
      })),
      claimWebhookEvent: vi.fn().mockResolvedValue(true)
    };
    const userRepo = {
      getUserById: vi.fn().mockResolvedValue({
        userId: 'stu-1',
        email: 's1@campus.edu',
        fullName: 'Student 1',
        role: 'STUDENT',
        status: 'ACTIVE',
        createdAt: '2026-12-05T00:00:00Z',
        updatedAt: '2026-12-05T00:00:00Z'
      })
    };

    const handler = createPaymentsHandler({
      getSecrets: secretsProvider,
      fetchImpl: fetchMock as never,
      paymentRepo: paymentRepo as never,
      userRepo: userRepo as never,
      auditRepo: { recordEvent: vi.fn().mockResolvedValue(undefined) } as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const token = await sign('stu-1', 's1@campus.edu');

    // 1. Create order -> returns public keyId only, NEVER keySecret
    const createRes = await handler(
      makeEvent({
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'idempotency-key': 'idem-pay-1'
        },
        body: JSON.stringify({
          amountPaise: 10000,
          currency: 'INR',
          purpose: 'MOCK_PORTAL_VERIFICATION_DEPOSIT'
        })
      })
    );
    expect(createRes.statusCode).toBe(201);
    const createdBody = JSON.parse(createRes.body ?? '{}');
    expect(createdBody.data.orderId).toBe('order_test_001');
    expect(createdBody.data.razorpayKeyId).toBe(keyId);
    expect(createRes.body).not.toContain(keySecret);

    // 2. Invalid signature -> 401
    const badVerify = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/verify',
        rawPath: '/api/v1/payments/verify',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          orderId: 'order_test_001',
          paymentId: 'pay_test_001',
          signature: '0'.repeat(64),
          amountPaise: 10000,
          currency: 'INR'
        })
      })
    );
    expect(badVerify.statusCode).toBe(401);

    // 3. Amount mismatch -> 400
    const validSig = createHmac('sha256', keySecret)
      .update('order_test_001|pay_test_001')
      .digest('hex');
    const mismatchVerify = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/verify',
        rawPath: '/api/v1/payments/verify',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          orderId: 'order_test_001',
          paymentId: 'pay_test_001',
          signature: validSig,
          amountPaise: 500,
          currency: 'INR'
        })
      })
    );
    expect(mismatchVerify.statusCode).toBe(400);

    // 4. Valid verify -> 200 PAID
    const okVerify = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/verify',
        rawPath: '/api/v1/payments/verify',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          orderId: 'order_test_001',
          paymentId: 'pay_test_001',
          signature: validSig,
          amountPaise: 10000,
          currency: 'INR'
        })
      })
    );
    expect(okVerify.statusCode).toBe(200);
    expect(JSON.parse(okVerify.body ?? '{}').data.status).toBe('PAID');

    // 5. Refund flow
    paymentRepo.getOrderById.mockResolvedValueOnce({
      ...storedOrder,
      status: 'PAID',
      paymentId: 'pay_test_001'
    } as never);
    const refundRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/refunds',
        rawPath: '/api/v1/payments/refunds',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ orderId: 'order_test_001', reason: 'Demo refund simulation' })
      })
    );
    expect(refundRes.statusCode).toBe(200);
    expect(JSON.parse(refundRes.body ?? '{}').data.status).toBe('REFUNDED');
  });

  it('rejects live Razorpay keys and verifies webhooks idempotently', async () => {
    const paymentRepo = {
      getOrderById: vi.fn().mockResolvedValue({
        orderId: 'order_test_001',
        userId: 'stu-1',
        amountPaise: 10000,
        currency: 'INR',
        status: 'CREATED'
      }),
      updateOrderState: vi.fn().mockResolvedValue({ orderId: 'order_test_001', status: 'FAILED' }),
      claimWebhookEvent: vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    };
    const handler = createPaymentsHandler({
      getSecrets: vi.fn().mockResolvedValue({ keyId: 'rzp_live_forbidden', keySecret, webhookSecret }),
      fetchImpl: vi.fn() as never,
      paymentRepo: paymentRepo as never,
      userRepo: {
        getUserById: vi.fn().mockResolvedValue({
          userId: 'stu-1',
          email: 's1@campus.edu',
          fullName: 'S1',
          role: 'STUDENT',
          status: 'ACTIVE',
          createdAt: '2026-12-05T00:00:00Z',
          updatedAt: '2026-12-05T00:00:00Z'
        })
      } as never,
      auditRepo: { recordEvent: vi.fn().mockResolvedValue(undefined) } as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const token = await sign('stu-1', 's1@campus.edu');
    const liveKeyRes = await handler(
      makeEvent({
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ amountPaise: 10000, currency: 'INR', purpose: 'TEST' })
      })
    );
    expect(liveKeyRes.statusCode).toBe(500);

    // Webhook invalid signature -> 401
    const rawWebhook = JSON.stringify({
      event: 'payment.failed',
      payload: { payment: { entity: { id: 'pay_1', order_id: 'order_test_001' } } }
    });
    const badWh = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/webhook',
        rawPath: '/api/v1/payments/webhook',
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': 'invalid',
          'x-razorpay-event-id': 'evt_wh_1'
        },
        body: rawWebhook
      })
    );
    expect(badWh.statusCode).toBe(401);

    // Valid webhook -> 200 processed; duplicate -> 200 idempotent skip
    const goodSig = createHmac('sha256', webhookSecret).update(rawWebhook).digest('hex');
    const okWh = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/webhook',
        rawPath: '/api/v1/payments/webhook',
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': goodSig,
          'x-razorpay-event-id': 'evt_wh_1'
        },
        body: rawWebhook
      })
    );
    expect(okWh.statusCode).toBe(200);
    expect(JSON.parse(okWh.body ?? '{}').data.duplicate).toBe(false);

    const dupWh = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/webhook',
        rawPath: '/api/v1/payments/webhook',
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': goodSig,
          'x-razorpay-event-id': 'evt_wh_1'
        },
        body: rawWebhook
      })
    );
    expect(dupWh.statusCode).toBe(200);
    expect(JSON.parse(dupWh.body ?? '{}').data.duplicate).toBe(true);
  });

  it('loads Razorpay test keys from .env fallback when secretArn is empty and rejects live keys', async () => {
    resetRazorpaySecretsCache();
    await expect(loadRazorpayTestCredentials(region, '')).rejects.toMatchObject({
      code: 'PAYMENT_NOT_CONFIGURED',
      statusCode: 503
    });

    resetRazorpaySecretsCache();
    await expect(
      loadRazorpayTestCredentials(region, '', undefined, {
        keyId: 'rzp_live_forbidden',
        keySecret: 'secret_12345678'
      })
    ).rejects.toThrow();

    resetRazorpaySecretsCache();
    const loaded = await loadRazorpayTestCredentials(region, '', undefined, {
      keyId: 'rzp_test_env_123',
      keySecret: 'env_secret_123456'
    });
    expect(loaded.keyId).toBe('rzp_test_env_123');
    expect(loaded.keySecret).toBe('env_secret_123456');
  });

  it('handles subscription plans, create-order, signature verify + atomic activation, duplicate verify idempotency, cancel/failure, history, and IDOR guard', async () => {
    const secretsProvider = vi.fn().mockResolvedValue({ keyId, keySecret, webhookSecret });
    const ordersStore = new Map<string, Record<string, unknown>>();
    let activeSub: Record<string, unknown> | null = null;

    const paymentRepo = {
      getIdempotentOrder: vi.fn().mockResolvedValue(null),
      saveOrder: vi.fn().mockImplementation(async (order) => {
        ordersStore.set(order.orderId, order);
        return order;
      }),
      getOrderById: vi.fn().mockImplementation(async (id) => ordersStore.get(id) ?? null),
      getPaymentByAnyId: vi.fn().mockImplementation(async (id) => {
        for (const o of ordersStore.values()) {
          if (o.orderId === id || o.transactionId === id) return o;
        }
        return null;
      }),
      updateOrderState: vi.fn().mockImplementation(async (id, status, extra) => {
        const curr = ordersStore.get(id);
        const next = { ...curr, status, ...extra, updatedAt: new Date().toISOString() };
        ordersStore.set(id, next);
        return next;
      }),
      completePaymentAndActivateSubscription: vi
        .fn()
        .mockImplementation(async ({ order, status, paymentId, paymentMethod, subscription }) => {
          const updated = {
            ...order,
            status,
            paymentId,
            ...(paymentMethod ? { paymentMethod } : {}),
            ...(subscription
              ? { activatedAt: subscription.activatedAt, expiresAt: subscription.expiresAt }
              : {})
          };
          ordersStore.set(order.orderId, updated);
          if (subscription) activeSub = subscription;
          return { order: updated, subscription, alreadyProcessed: false };
        }),
      listPaymentsByUser: vi.fn().mockImplementation(async (userId) => ({
        items: Array.from(ordersStore.values()).filter((o) => o.userId === userId)
      })),
      getSubscriptionByUser: vi.fn().mockImplementation(async () => activeSub),
      claimWebhookEvent: vi.fn().mockResolvedValue(true)
    };

    const usersMap: Record<string, Record<string, unknown>> = {
      'stu-1': { userId: 'stu-1', email: 's1@campus.edu', fullName: 'S1', role: 'STUDENT', status: 'ACTIVE' },
      'stu-2': { userId: 'stu-2', email: 's2@campus.edu', fullName: 'S2', role: 'STUDENT', status: 'ACTIVE' }
    };

    const fetchMock = vi
      .fn()
      // 1. create-order #1 (starter_monthly)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'order_sub_1', amount: 19900, currency: 'INR', status: 'created' })
      })
      // 2. fetch payment method on verify
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'pay_sub_1', method: 'upi' })
      })
      // 3. create-order #2 (for cancel)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'order_sub_2', amount: 49900, currency: 'INR', status: 'created' })
      });

    const handler = createPaymentsHandler({
      getSecrets: secretsProvider,
      fetchImpl: fetchMock as never,
      paymentRepo: paymentRepo as never,
      userRepo: { getUserById: vi.fn().mockImplementation(async (id) => usersMap[id] ?? null) } as never,
      auditRepo: { recordEvent: vi.fn().mockResolvedValue(undefined) } as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const token1 = await sign('stu-1', 's1@campus.edu');
    const token2 = await sign('stu-2', 's2@campus.edu');

    // 1. List plans
    const plansRes = await handler(
      makeEvent({
        routeKey: 'GET /api/v1/subscriptions/plans',
        rawPath: '/api/v1/subscriptions/plans',
        requestContext: {
          ...makeEvent().requestContext,
          http: { ...makeEvent().requestContext.http, method: 'GET', path: '/api/v1/subscriptions/plans' }
        },
        headers: { authorization: `Bearer ${token1}` }
      })
    );
    expect(plansRes.statusCode).toBe(200);
    expect(JSON.parse(plansRes.body ?? '{}').data.plans.length).toBeGreaterThanOrEqual(3);

    // 2. Create subscription order using authoritative plan price
    const createRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/create-order',
        rawPath: '/api/v1/payments/create-order',
        headers: { authorization: `Bearer ${token1}`, 'content-type': 'application/json' },
        body: JSON.stringify({ planId: 'starter_monthly', currency: 'INR' })
      })
    );
    expect(createRes.statusCode).toBe(201);
    const createdOrder = JSON.parse(createRes.body ?? '{}').data;
    expect(createdOrder.transactionId).toMatch(/^TXN-/);
    expect(createdOrder.amountPaise).toBe(19900);

    // 3. Verify valid payment -> SUCCESS + activates subscription
    const validSig = createHmac('sha256', keySecret).update('order_sub_1|pay_sub_1').digest('hex');
    const verifyRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/verify',
        rawPath: '/api/v1/payments/verify',
        headers: { authorization: `Bearer ${token1}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          orderId: 'order_sub_1',
          paymentId: 'pay_sub_1',
          signature: validSig,
          amountPaise: 19900,
          currency: 'INR'
        })
      })
    );
    expect(verifyRes.statusCode).toBe(200);
    const verifiedBody = JSON.parse(verifyRes.body ?? '{}').data;
    expect(verifiedBody.status).toBe('SUCCESS');
    expect(verifiedBody.paymentMethod).toBe('UPI');
    expect(verifiedBody.subscription?.planId).toBe('starter_monthly');
    expect(paymentRepo.completePaymentAndActivateSubscription).toHaveBeenCalledTimes(1);

    // 4. Duplicate verification does NOT activate again
    const dupVerifyRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/verify',
        rawPath: '/api/v1/payments/verify',
        headers: { authorization: `Bearer ${token1}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          orderId: 'order_sub_1',
          paymentId: 'pay_sub_1',
          signature: validSig,
          amountPaise: 19900,
          currency: 'INR'
        })
      })
    );
    expect(dupVerifyRes.statusCode).toBe(200);
    expect(JSON.parse(dupVerifyRes.body ?? '{}').data.alreadyVerified).toBe(true);
    expect(paymentRepo.completePaymentAndActivateSubscription).toHaveBeenCalledTimes(1);

    // 5. Create order #2 and cancel it (records CANCELLED without touching subscription)
    await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/create-order',
        rawPath: '/api/v1/payments/create-order',
        headers: { authorization: `Bearer ${token1}`, 'content-type': 'application/json' },
        body: JSON.stringify({ planId: 'pro_semester', currency: 'INR' })
      })
    );
    const cancelRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/cancel',
        rawPath: '/api/v1/payments/cancel',
        headers: { authorization: `Bearer ${token1}`, 'content-type': 'application/json' },
        body: JSON.stringify({ orderId: 'order_sub_2', status: 'CANCELLED', reason: 'Closed modal' })
      })
    );
    expect(cancelRes.statusCode).toBe(200);
    expect(JSON.parse(cancelRes.body ?? '{}').data.status).toBe('CANCELLED');
    expect((activeSub as Record<string, unknown> | null)?.planId).toBe('starter_monthly');

    // A FAILED order must stay FAILED even if Checkout fires ondismiss CANCELLED afterwards
    await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/cancel',
        rawPath: '/api/v1/payments/cancel',
        headers: { authorization: `Bearer ${token1}`, 'content-type': 'application/json' },
        body: JSON.stringify({ orderId: 'order_sub_2', status: 'FAILED', reason: 'Bank declined' })
      })
    );
    const afterDismiss = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/payments/cancel',
        rawPath: '/api/v1/payments/cancel',
        headers: { authorization: `Bearer ${token1}`, 'content-type': 'application/json' },
        body: JSON.stringify({ orderId: 'order_sub_2', status: 'CANCELLED', reason: 'Closed modal' })
      })
    );
    expect(afterDismiss.statusCode).toBe(200);
    expect(JSON.parse(afterDismiss.body ?? '{}').data.status).toBe('FAILED');

    // 6. History scoped to user + IDOR protection on /payments/:paymentId
    const historyRes = await handler(
      makeEvent({
        routeKey: 'GET /api/v1/payments/history',
        rawPath: '/api/v1/payments/history',
        requestContext: {
          ...makeEvent().requestContext,
          http: { ...makeEvent().requestContext.http, method: 'GET', path: '/api/v1/payments/history' }
        },
        headers: { authorization: `Bearer ${token1}` }
      })
    );
    expect(historyRes.statusCode).toBe(200);
    expect(JSON.parse(historyRes.body ?? '{}').data).toHaveLength(2);

    const idorRes = await handler(
      makeEvent({
        routeKey: 'GET /api/v1/payments/{paymentId}',
        rawPath: `/api/v1/payments/${createdOrder.transactionId}`,
        pathParameters: { paymentId: createdOrder.transactionId },
        requestContext: {
          ...makeEvent().requestContext,
          http: {
            ...makeEvent().requestContext.http,
            method: 'GET',
            path: `/api/v1/payments/${createdOrder.transactionId}`
          }
        },
        headers: { authorization: `Bearer ${token2}` }
      })
    );
    expect(idorRes.statusCode).toBe(403);
  });
});
