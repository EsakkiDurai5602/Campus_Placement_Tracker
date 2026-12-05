import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createAuthHandler } from '../src/handlers/auth.js';
import { createUsersHandler } from '../src/handlers/users.js';
import { handler as healthHandler } from '../src/handlers/health.js';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { resetEnvCache } from '../src/shared/env.js';
import { Keys } from '../src/repositories/keys.js';

function makeEvent(overrides: Partial<APIGatewayProxyEventV2> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: 'GET /api/v1/health',
    rawPath: '/api/v1/health',
    rawQueryString: '',
    headers: {
      origin: 'http://localhost:3000',
      'content-type': 'application/json'
    },
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-1',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: {
        method: 'GET',
        path: '/api/v1/health',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest'
      },
      requestId: 'req-test-1',
      routeKey: 'GET /api/v1/health',
      stage: '$default',
      time: '05/Dec/2026:03:00:00 +0000',
      timeEpoch: 1796439600000
    },
    isBase64Encoded: false,
    ...overrides
  };
}

function postEvent(path: string, body: unknown, headers: Record<string, string> = {}) {
  const base = makeEvent();
  return makeEvent({
    routeKey: `POST ${path}`,
    rawPath: path,
    headers: { ...base.headers, ...headers },
    requestContext: {
      ...base.requestContext,
      http: { ...base.requestContext.http, method: 'POST', path }
    },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
}

describe('Auth & Users Lambda Handlers (TDD + Negative Security Tests)', () => {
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

  async function signToken(sub: string, email: string) {
    return new SignJWT({ sub, email, token_use: 'id', aud: clientId })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setExpirationTime('10m')
      .sign(privateKey);
  }

  it('builds consistent DynamoDB single-table keys', () => {
    expect(Keys.userRole('u1', 'STUDENT')).toEqual({ PK: 'USER#u1', SK: 'ROLE#STUDENT' });
  });

  it('health handler returns 200 with environment status', async () => {
    const res = await healthHandler(makeEvent());
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body ?? '{}');
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('ok');
  });

  it('signup rejects role escalation attempts and forces STUDENT role', async () => {
    const cognitoAuthService = {
      signup: vi.fn().mockResolvedValue({ userSub: 'stu-100', userConfirmed: false })
    };
    const userRepo = {
      createUser: vi.fn().mockResolvedValue({
        userId: 'stu-100',
        email: 'new@campus.edu',
        fullName: 'New Student',
        role: 'STUDENT',
        status: 'ACTIVE',
        createdAt: '2026-12-05T03:00:00.000Z',
        updatedAt: '2026-12-05T03:00:00.000Z'
      }),
      getUserById: vi.fn(),
      getUserByEmail: vi.fn()
    };
    const verifier = createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks });

    const authHandler = createAuthHandler({
      cognitoAuthService: cognitoAuthService as never,
      userRepo: userRepo as never,
      auditRepo: { recordEvent: vi.fn() } as never,
      jwtVerifier: verifier
    });

    const maliciousRes = await authHandler(
      postEvent('/api/v1/auth/signup', {
        email: 'new@campus.edu',
        fullName: 'Attacker',
        role: 'TPO'
      })
    );
    expect(maliciousRes.statusCode).toBe(400);
    expect(cognitoAuthService.signup).not.toHaveBeenCalled();

    const malformedRes = await authHandler(postEvent('/api/v1/auth/signup', '{bad-json'));
    expect(malformedRes.statusCode).toBe(400);

    const validRes = await authHandler(
      postEvent('/api/v1/auth/signup', {
        email: 'new@campus.edu',
        fullName: 'New Student',
        department: 'CSE',
        graduationYear: 2027
      })
    );
    expect(validRes.statusCode).toBe(201);
  });

  it('handles confirm-otp, resend-otp, login/start, login/verify, refresh, /auth/me, and 404 routes', async () => {
    const cognitoAuthService = {
      signup: vi.fn(),
      confirmOtp: vi.fn().mockResolvedValue({ confirmed: true }),
      resendOtp: vi.fn().mockResolvedValue({ sent: true }),
      startEmailOtpLogin: vi.fn().mockResolvedValue({ challengeName: 'EMAIL_OTP', session: 'sess-1' }),
      verifyEmailOtpLogin: vi.fn().mockResolvedValue({
        accessToken: 'acc',
        idToken: 'idt',
        refreshToken: 'ref',
        expiresIn: 3600
      }),
      refreshSession: vi.fn().mockResolvedValue({
        accessToken: 'acc2',
        idToken: 'idt2',
        expiresIn: 3600
      })
    };
    const userRepo = {
      getUserById: vi.fn(async (id: string) => {
        if (id === 'stu-1') {
          return {
            userId: 'stu-1',
            email: 's1@campus.edu',
            fullName: 'Student One',
            role: 'STUDENT',
            status: 'ACTIVE',
            createdAt: '2026-12-05T00:00:00Z',
            updatedAt: '2026-12-05T00:00:00Z'
          };
        }
        if (id === 'disabled-1') {
          return {
            userId: 'disabled-1',
            email: 'dis@campus.edu',
            fullName: 'Disabled',
            role: 'STUDENT',
            status: 'DISABLED',
            createdAt: '2026-12-05T00:00:00Z',
            updatedAt: '2026-12-05T00:00:00Z'
          };
        }
        return null;
      })
    };
    const verifier = createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks });

    const authHandler = createAuthHandler({
      cognitoAuthService: cognitoAuthService as never,
      userRepo: userRepo as never,
      auditRepo: { recordEvent: vi.fn() } as never,
      jwtVerifier: verifier
    });

    expect((await authHandler(postEvent('/api/v1/auth/confirm-otp', { email: 's1@campus.edu', otp: '123456' }))).statusCode).toBe(200);
    expect((await authHandler(postEvent('/api/v1/auth/resend-otp', { email: 's1@campus.edu' }))).statusCode).toBe(200);
    expect((await authHandler(postEvent('/api/v1/auth/login/start', { email: 's1@campus.edu' }))).statusCode).toBe(200);
    expect((await authHandler(postEvent('/api/v1/auth/login/verify', { email: 's1@campus.edu', session: 'sess-1', otp: '123456' }))).statusCode).toBe(200);
    expect((await authHandler(postEvent('/api/v1/auth/refresh', { refreshToken: 'ref' }))).statusCode).toBe(200);

    // Missing token -> 401
    expect(
      (await authHandler(makeEvent({ routeKey: 'GET /api/v1/auth/me', rawPath: '/api/v1/auth/me' }))).statusCode
    ).toBe(401);

    // Bad header format -> 401
    expect(
      (
        await authHandler(
          makeEvent({
            routeKey: 'GET /api/v1/auth/me',
            rawPath: '/api/v1/auth/me',
            headers: { authorization: 'Basic abc' }
          })
        )
      ).statusCode
    ).toBe(401);

    // Disabled user -> 403
    const disabledToken = await signToken('disabled-1', 'dis@campus.edu');
    expect(
      (
        await authHandler(
          makeEvent({
            routeKey: 'GET /api/v1/auth/me',
            rawPath: '/api/v1/auth/me',
            headers: { authorization: `Bearer ${disabledToken}` }
          })
        )
      ).statusCode
    ).toBe(403);

    // Missing DB profile -> 401
    const ghostToken = await signToken('ghost-1', 'ghost@campus.edu');
    expect(
      (
        await authHandler(
          makeEvent({
            routeKey: 'GET /api/v1/auth/me',
            rawPath: '/api/v1/auth/me',
            headers: { authorization: `Bearer ${ghostToken}` }
          })
        )
      ).statusCode
    ).toBe(401);

    // Valid /auth/me -> 200
    const token = await signToken('stu-1', 's1@campus.edu');
    const authMe = await authHandler(
      makeEvent({
        routeKey: 'GET /api/v1/auth/me',
        rawPath: '/api/v1/auth/me',
        headers: { origin: 'http://localhost:3000', authorization: `Bearer ${token}` }
      })
    );
    expect(authMe.statusCode).toBe(200);

    // Unknown route -> 404
    expect(
      (await authHandler(makeEvent({ routeKey: 'GET /api/v1/auth/unknown', rawPath: '/api/v1/auth/unknown' }))).statusCode
    ).toBe(404);
  });

  it('enforces RBAC on /users/me, /users/provision, and /audit', async () => {
    const cognitoAuthService = {
      adminCreateStaffUser: vi.fn().mockResolvedValue({ userSub: 'rec-new-1' })
    };
    const userRepo = {
      getUserById: vi.fn(async (id: string) => {
        if (id === 'stu-1') {
          return {
            userId: 'stu-1',
            email: 's1@campus.edu',
            fullName: 'Student One',
            role: 'STUDENT',
            status: 'ACTIVE',
            createdAt: '2026-12-05T00:00:00Z',
            updatedAt: '2026-12-05T00:00:00Z'
          };
        }
        if (id === 'tpo-1') {
          return {
            userId: 'tpo-1',
            email: 'tpo@campus.edu',
            fullName: 'TPO Admin',
            role: 'TPO',
            status: 'ACTIVE',
            createdAt: '2026-12-05T00:00:00Z',
            updatedAt: '2026-12-05T00:00:00Z'
          };
        }
        return null;
      }),
      createUser: vi.fn().mockResolvedValue({
        userId: 'rec-new-1',
        email: 'hr@acme.com',
        fullName: 'Acme HR',
        role: 'RECRUITER',
        status: 'ACTIVE',
        companyName: 'Acme Corp',
        createdAt: '2026-12-05T03:00:00Z',
        updatedAt: '2026-12-05T03:00:00Z'
      }),
      updateProfile: vi.fn().mockResolvedValue({
        userId: 'stu-1',
        email: 's1@campus.edu',
        fullName: 'Student Updated',
        role: 'STUDENT',
        status: 'ACTIVE',
        createdAt: '2026-12-05T00:00:00Z',
        updatedAt: '2026-12-05T03:10:00Z'
      })
    };
    const auditRepo = {
      recordEvent: vi.fn().mockResolvedValue(undefined),
      listAuditEvents: vi.fn().mockResolvedValue({
        items: [{ eventId: 'evt-1' }],
        lastEvaluatedKey: { GSI3PK: 'AUDIT#ALL', GSI3SK: '2026-12-05#evt-1' }
      })
    };
    const verifier = createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks });

    const usersHandler = createUsersHandler({
      cognitoAuthService: cognitoAuthService as never,
      userRepo: userRepo as never,
      auditRepo: auditRepo as never,
      jwtVerifier: verifier
    });

    const studentToken = await signToken('stu-1', 's1@campus.edu');
    const tpoToken = await signToken('tpo-1', 'tpo@campus.edu');

    // GET /users/me -> 200
    expect(
      (
        await usersHandler(
          makeEvent({
            routeKey: 'GET /api/v1/users/me',
            rawPath: '/api/v1/users/me',
            headers: { authorization: `Bearer ${studentToken}` }
          })
        )
      ).statusCode
    ).toBe(200);

    // Valid PATCH /users/me -> 200 + audit record
    const basePatch = makeEvent();
    const validPatch = await usersHandler(
      makeEvent({
        routeKey: 'PATCH /api/v1/users/me',
        rawPath: '/api/v1/users/me',
        headers: { authorization: `Bearer ${studentToken}` },
        requestContext: {
          ...basePatch.requestContext,
          http: { ...basePatch.requestContext.http, method: 'PATCH', path: '/api/v1/users/me' }
        },
        body: JSON.stringify({ fullName: 'Student Updated' })
      })
    );
    expect(validPatch.statusCode).toBe(200);
    expect(auditRepo.recordEvent).toHaveBeenCalled();

    // Student blocked from /users/provision & /audit
    expect(
      (
        await usersHandler(
          postEvent(
            '/api/v1/users/provision',
            { email: 'hr@acme.com', fullName: 'HR', role: 'RECRUITER' },
            { authorization: `Bearer ${studentToken}` }
          )
        )
      ).statusCode
    ).toBe(403);

    expect(
      (
        await usersHandler(
          makeEvent({
            routeKey: 'GET /api/v1/audit',
            rawPath: '/api/v1/audit',
            headers: { authorization: `Bearer ${studentToken}` }
          })
        )
      ).statusCode
    ).toBe(403);

    // Student role escalation in PATCH /users/me -> 400
    expect(
      (
        await usersHandler(
          makeEvent({
            routeKey: 'PATCH /api/v1/users/me',
            rawPath: '/api/v1/users/me',
            headers: { authorization: `Bearer ${studentToken}` },
            requestContext: {
              ...basePatch.requestContext,
              http: { ...basePatch.requestContext.http, method: 'PATCH', path: '/api/v1/users/me' }
            },
            body: JSON.stringify({ role: 'TPO' })
          })
        )
      ).statusCode
    ).toBe(400);

    // TPO provision + paginated audit -> 201 & 200 with nextCursor
    expect(
      (
        await usersHandler(
          postEvent(
            '/api/v1/users/provision',
            { email: 'hr@acme.com', fullName: 'Acme HR', role: 'RECRUITER', companyName: 'Acme Corp' },
            { authorization: `Bearer ${tpoToken}` }
          )
        )
      ).statusCode
    ).toBe(201);

    const auditRes = await usersHandler(
      makeEvent({
        routeKey: 'GET /api/v1/audit',
        rawPath: '/api/v1/audit',
        headers: { authorization: `Bearer ${tpoToken}` }
      })
    );
    expect(auditRes.statusCode).toBe(200);
    const parsedAudit = JSON.parse(auditRes.body ?? '{}');
    expect(parsedAudit.meta.nextCursor).toBeDefined();

    // Unknown route -> 404
    expect(
      (
        await usersHandler(
          makeEvent({
            routeKey: 'GET /api/v1/users/unknown',
            rawPath: '/api/v1/users/unknown',
            headers: { authorization: `Bearer ${tpoToken}` }
          })
        )
      ).statusCode
    ).toBe(404);
  });
});
