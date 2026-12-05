import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { createNotificationsHandler } from '../src/handlers/notifications.js';
import { createDashboardHandler } from '../src/handlers/dashboard.js';
import { resetEnvCache } from '../src/shared/env.js';

function makeEvent(overrides: Partial<APIGatewayProxyEventV2> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: 'GET /api/v1/notifications',
    rawPath: '/api/v1/notifications',
    rawQueryString: '',
    headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' },
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-1',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: {
        method: 'GET',
        path: '/api/v1/notifications',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest'
      },
      requestId: 'req-m3-1',
      routeKey: 'GET /api/v1/notifications',
      stage: '$default',
      time: '05/Dec/2026:04:00:00 +0000',
      timeEpoch: 1796443200000
    },
    isBase64Encoded: false,
    ...overrides
  };
}

describe('Notifications & Dashboard Handlers', () => {
  const region = 'ap-south-1';
  const userPoolId = 'ap-south-1_TestPool1';
  const clientId = 'test-client-1';
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;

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
    process.env.APP_ENV = 'test';
    process.env.AWS_REGION = region;
    process.env.DYNAMODB_TABLE_NAME = 'placetrack-test';
    process.env.COGNITO_USER_POOL_ID = userPoolId;
    process.env.COGNITO_CLIENT_ID = clientId;
    process.env.ALLOWED_WEB_ORIGINS = 'http://localhost:3000';
    process.env.CURSOR_SIGNING_SALT = 'cursor-salt-test-1234567890123456';
  });

  const sign = (sub: string, email: string) =>
    new SignJWT({ sub, email, token_use: 'id', aud: clientId })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setExpirationTime('10m')
      .sign(privateKey);

  it('lists and marks notifications read for authenticated user', async () => {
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
    const notificationRepo = {
      listByUser: vi.fn().mockResolvedValue({ items: [{ notificationId: 'n1', read: false }] }),
      markRead: vi.fn().mockResolvedValue({ notificationId: 'n1', read: true })
    };
    const handler = createNotificationsHandler({
      userRepo: userRepo as never,
      notificationRepo: notificationRepo as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const token = await sign('stu-1', 's1@campus.edu');
    const listRes = await handler(
      makeEvent({ headers: { authorization: `Bearer ${token}` } })
    );
    expect(listRes.statusCode).toBe(200);

    const base = makeEvent();
    const readRes = await handler(
      makeEvent({
        routeKey: 'PATCH /api/v1/notifications/{notificationId}/read',
        rawPath: '/api/v1/notifications/n1/read',
        pathParameters: { notificationId: 'n1' },
        headers: { authorization: `Bearer ${token}` },
        requestContext: {
          ...base.requestContext,
          http: { ...base.requestContext.http, method: 'PATCH', path: '/api/v1/notifications/n1/read' }
        }
      })
    );
    expect(readRes.statusCode).toBe(200);
  });

  it('restricts dashboard endpoints to TPO (403 for student, 200 for TPO)', async () => {
    const userRepo = {
      getUserById: vi.fn(async (id: string) => ({
        userId: id,
        email: `${id}@campus.edu`,
        fullName: id,
        role: id.startsWith('tpo') ? 'TPO' : 'STUDENT',
        status: 'ACTIVE',
        createdAt: '2026-12-05T00:00:00Z',
        updatedAt: '2026-12-05T00:00:00Z'
      }))
    };
    const dashboardRepo = {
      getSummary: vi.fn().mockResolvedValue({ totalDrives: 50, publishedDrives: 45, statusCounts: {} }),
      getDailyMetrics: vi.fn().mockResolvedValue([{ date: '2026-12-05', drivesCreated: 3, applicationsSubmitted: 40 }])
    };
    const handler = createDashboardHandler({
      userRepo: userRepo as never,
      dashboardRepo: dashboardRepo as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const stuToken = await sign('stu-1', 's1@campus.edu');
    const tpoToken = await sign('tpo-1', 'tpo@campus.edu');

    expect(
      (
        await handler(
          makeEvent({
            routeKey: 'GET /api/v1/dashboard/summary',
            rawPath: '/api/v1/dashboard/summary',
            headers: { authorization: `Bearer ${stuToken}` }
          })
        )
      ).statusCode
    ).toBe(403);

    expect(
      (
        await handler(
          makeEvent({
            routeKey: 'GET /api/v1/dashboard/summary',
            rawPath: '/api/v1/dashboard/summary',
            headers: { authorization: `Bearer ${tpoToken}` }
          })
        )
      ).statusCode
    ).toBe(200);

    expect(
      (
        await handler(
          makeEvent({
            routeKey: 'GET /api/v1/dashboard/daily',
            rawPath: '/api/v1/dashboard/daily',
            headers: { authorization: `Bearer ${tpoToken}` }
          })
        )
      ).statusCode
    ).toBe(200);
  });
});
