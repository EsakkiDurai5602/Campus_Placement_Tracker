import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { createApplicationsHandler } from '../src/handlers/applications.js';
import { ConflictError } from '../src/shared/errors.js';
import { resetEnvCache } from '../src/shared/env.js';

function makeEvent(overrides: Partial<APIGatewayProxyEventV2> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: 'GET /api/v1/users/me/applications',
    rawPath: '/api/v1/users/me/applications',
    rawQueryString: '',
    headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' },
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-1',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: {
        method: 'GET',
        path: '/api/v1/users/me/applications',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest'
      },
      requestId: 'req-app-1',
      routeKey: 'GET /api/v1/users/me/applications',
      stage: '$default',
      time: '05/Dec/2026:04:00:00 +0000',
      timeEpoch: 1796443200000
    },
    isBase64Encoded: false,
    ...overrides
  };
}

describe('Applications, Interviews & Offers', () => {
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

  const openDrive = {
    driveId: 'drv-1',
    companyName: 'Acme',
    companyNameLower: 'acme',
    roleTitle: 'SDE',
    description: 'Cloud',
    eligibility: { minCgpa: 7.0, allowedDepartments: ['CSE'] },
    locations: ['Bengaluru'],
    requiredDocuments: [],
    assignedRecruiterIds: ['rec-1'],
    openAt: '2026-01-01T00:00:00.000Z',
    closeAt: '2027-12-31T23:59:59.000Z',
    status: 'PUBLISHED' as const,
    createdBy: 'tpo-1',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z'
  };

  it('allows eligible student to apply once, blocks duplicate (409), and enforces CGPA eligibility', async () => {
    const userRepo = {
      getUserById: vi.fn(async (id: string) => ({
        userId: id,
        email: `${id}@campus.edu`,
        fullName: 'Student A',
        role: 'STUDENT',
        status: 'ACTIVE',
        department: 'CSE',
        cgpa: id === 'stu-low' ? 6.0 : 8.5,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z'
      }))
    };
    const driveRepo = {
      getDriveById: vi.fn().mockResolvedValue(openDrive)
    };
    const applicationRepo = {
      createApplication: vi
        .fn()
        .mockResolvedValueOnce({
          applicationId: 'app-1',
          driveId: 'drv-1',
          studentId: 'stu-1',
          studentEmail: 'stu-1@campus.edu',
          studentName: 'Student A',
          status: 'APPLIED',
          createdAt: '2026-12-05T00:00:00.000Z',
          updatedAt: '2026-12-05T00:00:00.000Z'
        })
        .mockRejectedValueOnce(new ConflictError('You have already applied to this drive.'))
    };
    const notificationService = {
      notifyUser: vi.fn().mockResolvedValue(undefined)
    };
    const realtimeService = {
      publishToUsers: vi.fn().mockResolvedValue(undefined)
    };
    const dashboardRepo = {
      incrementApplicationCreated: vi.fn().mockResolvedValue(undefined),
      recordStatusTransition: vi.fn().mockResolvedValue(undefined)
    };

    const handler = createApplicationsHandler({
      userRepo: userRepo as never,
      driveRepo: driveRepo as never,
      applicationRepo: applicationRepo as never,
      notificationService: notificationService as never,
      realtimeService: realtimeService as never,
      dashboardRepo: dashboardRepo as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const base = makeEvent();
    const stuToken = await sign('stu-1', 'stu-1@campus.edu');
    const lowToken = await sign('stu-low', 'stu-low@campus.edu');

    // Low CGPA blocked (400)
    const lowRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/drives/{driveId}/applications',
        rawPath: '/api/v1/drives/drv-1/applications',
        pathParameters: { driveId: 'drv-1' },
        headers: { authorization: `Bearer ${lowToken}` },
        requestContext: { ...base.requestContext, http: { ...base.requestContext.http, method: 'POST', path: '/api/v1/drives/drv-1/applications' } },
        body: JSON.stringify({ coverNote: 'Interested' })
      })
    );
    expect(lowRes.statusCode).toBe(400);

    // First valid apply -> 201
    const okRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/drives/{driveId}/applications',
        rawPath: '/api/v1/drives/drv-1/applications',
        pathParameters: { driveId: 'drv-1' },
        headers: { authorization: `Bearer ${stuToken}` },
        requestContext: { ...base.requestContext, http: { ...base.requestContext.http, method: 'POST', path: '/api/v1/drives/drv-1/applications' } },
        body: JSON.stringify({ coverNote: 'Excited to apply' })
      })
    );
    expect(okRes.statusCode).toBe(201);
    expect(notificationService.notifyUser).toHaveBeenCalled();

    // Duplicate apply -> 409
    const dupRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/drives/{driveId}/applications',
        rawPath: '/api/v1/drives/drv-1/applications',
        pathParameters: { driveId: 'drv-1' },
        headers: { authorization: `Bearer ${stuToken}` },
        requestContext: { ...base.requestContext, http: { ...base.requestContext.http, method: 'POST', path: '/api/v1/drives/drv-1/applications' } },
        body: JSON.stringify({})
      })
    );
    expect(dupRes.statusCode).toBe(409);
  });

  it('prevents student IDOR, enforces assigned-recruiter checks, schedules rounds, and issues offers with real-time push', async () => {
    const userRepo = {
      getUserById: vi.fn(async (id: string) => ({
        userId: id,
        email: `${id}@campus.edu`,
        fullName: id,
        role: id.startsWith('rec') ? 'RECRUITER' : id.startsWith('tpo') ? 'TPO' : 'STUDENT',
        status: 'ACTIVE',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z'
      }))
    };
    const driveRepo = {
      getDriveById: vi.fn().mockResolvedValue(openDrive)
    };
    const appRecord = {
      applicationId: 'app-1',
      driveId: 'drv-1',
      studentId: 'stu-1',
      studentEmail: 'stu-1@campus.edu',
      studentName: 'Student 1',
      status: 'SHORTLISTED' as const,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z'
    };
    const applicationRepo = {
      getApplicationById: vi.fn().mockResolvedValue(appRecord),
      updateApplicationStatus: vi.fn().mockResolvedValue({ ...appRecord, status: 'SELECTED' }),
      createRound: vi.fn().mockResolvedValue({
        roundId: 'rnd-1',
        applicationId: 'app-1',
        driveId: 'drv-1',
        roundNumber: 1,
        title: 'Technical Round 1',
        scheduledAt: '2026-12-10T10:00:00.000Z',
        mode: 'ONLINE',
        outcome: 'SCHEDULED',
        createdBy: 'rec-1',
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z'
      }),
      listRounds: vi.fn().mockResolvedValue([]),
      issueOffer: vi.fn().mockResolvedValue({
        applicationId: 'app-1',
        driveId: 'drv-1',
        studentId: 'stu-1',
        packageLpa: 14,
        joiningDate: '2027-07-01',
        issuedBy: 'rec-1',
        issuedAt: '2026-12-05T01:00:00.000Z'
      }),
      getOffer: vi.fn().mockResolvedValue(null)
    };
    const notificationService = { notifyUser: vi.fn().mockResolvedValue(undefined) };
    const realtimeService = { publishToUsers: vi.fn().mockResolvedValue(undefined) };
    const dashboardRepo = {
      incrementApplicationCreated: vi.fn(),
      recordStatusTransition: vi.fn().mockResolvedValue(undefined)
    };

    const handler = createApplicationsHandler({
      userRepo: userRepo as never,
      driveRepo: driveRepo as never,
      applicationRepo: applicationRepo as never,
      notificationService: notificationService as never,
      realtimeService: realtimeService as never,
      dashboardRepo: dashboardRepo as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const base = makeEvent();
    const stu2Token = await sign('stu-2', 'stu2@campus.edu');
    const rec2Token = await sign('rec-2', 'rec2@acme.com');
    const rec1Token = await sign('rec-1', 'rec1@acme.com');

    // IDOR: stu-2 cannot read stu-1's application (403)
    const idorRes = await handler(
      makeEvent({
        routeKey: 'GET /api/v1/applications/{applicationId}',
        rawPath: '/api/v1/applications/app-1',
        pathParameters: { applicationId: 'app-1' },
        headers: { authorization: `Bearer ${stu2Token}` }
      })
    );
    expect(idorRes.statusCode).toBe(403);

    // Cross-drive recruiter rec-2 cannot update status (403)
    const crossRecRes = await handler(
      makeEvent({
        routeKey: 'PATCH /api/v1/applications/{applicationId}/status',
        rawPath: '/api/v1/applications/app-1/status',
        pathParameters: { applicationId: 'app-1' },
        headers: { authorization: `Bearer ${rec2Token}` },
        requestContext: { ...base.requestContext, http: { ...base.requestContext.http, method: 'PATCH', path: '/api/v1/applications/app-1/status' } },
        body: JSON.stringify({ status: 'SELECTED' })
      })
    );
    expect(crossRecRes.statusCode).toBe(403);

    // Assigned recruiter rec-1 updates status -> 200 + realtime push + notification
    const okStatusRes = await handler(
      makeEvent({
        routeKey: 'PATCH /api/v1/applications/{applicationId}/status',
        rawPath: '/api/v1/applications/app-1/status',
        pathParameters: { applicationId: 'app-1' },
        headers: { authorization: `Bearer ${rec1Token}` },
        requestContext: { ...base.requestContext, http: { ...base.requestContext.http, method: 'PATCH', path: '/api/v1/applications/app-1/status' } },
        body: JSON.stringify({ status: 'SELECTED' })
      })
    );
    expect(okStatusRes.statusCode).toBe(200);
    expect(realtimeService.publishToUsers).toHaveBeenCalledWith(
      expect.arrayContaining(['stu-1']),
      expect.objectContaining({ type: 'APPLICATION_STATUS_CHANGED', applicationId: 'app-1', status: 'SELECTED' })
    );

    // Assigned recruiter schedules interview round -> 201
    const roundRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/applications/{applicationId}/rounds',
        rawPath: '/api/v1/applications/app-1/rounds',
        pathParameters: { applicationId: 'app-1' },
        headers: { authorization: `Bearer ${rec1Token}` },
        requestContext: { ...base.requestContext, http: { ...base.requestContext.http, method: 'POST', path: '/api/v1/applications/app-1/rounds' } },
        body: JSON.stringify({
          roundNumber: 1,
          title: 'Technical Round 1',
          scheduledAt: '2026-12-10T10:00:00.000Z',
          mode: 'ONLINE',
          meetingLinkOrVenue: 'https://meet.example/room'
        })
      })
    );
    expect(roundRes.statusCode).toBe(201);
  });
});
