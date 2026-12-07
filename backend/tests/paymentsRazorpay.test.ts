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
});
