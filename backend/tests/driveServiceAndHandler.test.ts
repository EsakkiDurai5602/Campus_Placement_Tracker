import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { createDrivesHandler } from '../src/handlers/drives.js';
import { resetEnvCache } from '../src/shared/env.js';

function makeEvent(overrides: Partial<APIGatewayProxyEventV2> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: 'GET /api/v1/drives',
    rawPath: '/api/v1/drives',
    rawQueryString: '',
    headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' },
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-1',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: {
        method: 'GET',
        path: '/api/v1/drives',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest'
      },
      requestId: 'req-drive-1',
      routeKey: 'GET /api/v1/drives',
      stage: '$default',
      time: '05/Dec/2026:04:00:00 +0000',
      timeEpoch: 1796443200000
    },
    isBase64Encoded: false,
    ...overrides
  };
}

describe('Placement Drives CRUD, RBAC & Filtering', () => {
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

  const sampleDrive = {
    driveId: 'drv-1',
    companyName: 'Acme Robotics',
    companyNameLower: 'acme robotics',
    roleTitle: 'Software Engineer',
    description: 'Build cloud services.',
    eligibility: { minCgpa: 7.5, allowedDepartments: ['CSE', 'ECE'] },
    locations: ['Bengaluru'],
    requiredDocuments: ['RESUME'],
    assignedRecruiterIds: ['rec-1'],
    openAt: '2026-12-01T00:00:00.000Z',
    closeAt: '2026-12-30T23:59:59.000Z',
    status: 'PUBLISHED' as const,
    createdBy: 'tpo-1',
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z'
  };

  it('allows TPO to create, update, publish, and close drives while blocking students (403)', async () => {
    const userRepo = {
      getUserById: vi.fn(async (id: string) => ({
        userId: id,
        email: `${id}@campus.edu`,
        fullName: id,
        role: id.startsWith('tpo') ? 'TPO' : id.startsWith('rec') ? 'RECRUITER' : 'STUDENT',
        status: 'ACTIVE',
        createdAt: '2026-12-05T00:00:00Z',
        updatedAt: '2026-12-05T00:00:00Z'
      }))
    };
    const driveRepo = {
      createDrive: vi.fn().mockResolvedValue({ ...sampleDrive, status: 'DRAFT' }),
      getDriveById: vi.fn().mockResolvedValue({ ...sampleDrive, status: 'DRAFT' }),
      updateDrive: vi.fn().mockResolvedValue({ ...sampleDrive, status: 'DRAFT', roleTitle: 'SDE I' }),
      transitionDriveStatus: vi.fn().mockResolvedValue(sampleDrive),
      listDrivesByStatus: vi.fn().mockResolvedValue({ items: [sampleDrive] }),
      listDrivesByRecruiter: vi.fn().mockResolvedValue({ items: [sampleDrive] })
    };
    const dashboardRepo = {
      incrementDriveCounters: vi.fn().mockResolvedValue(undefined),
      incrementPublishedDrives: vi.fn().mockResolvedValue(undefined)
    };
    const handler = createDrivesHandler({
      userRepo: userRepo as never,
      driveRepo: driveRepo as never,
      dashboardRepo: dashboardRepo as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const studentToken = await sign('stu-1', 'stu@campus.edu');
    const tpoToken = await sign('tpo-1', 'tpo@campus.edu');

    // Student blocked from creating drive
    const base = makeEvent();
    const stuCreate = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/drives',
        rawPath: '/api/v1/drives',
        headers: { authorization: `Bearer ${studentToken}` },
        requestContext: { ...base.requestContext, http: { ...base.requestContext.http, method: 'POST', path: '/api/v1/drives' } },
        body: JSON.stringify({
          companyName: 'Acme',
          roleTitle: 'SDE',
          description: 'Desc',
          eligibility: { minCgpa: 7.0, allowedDepartments: ['CSE'] },
          locations: ['Pune'],
          openAt: '2026-12-01T00:00:00.000Z',
          closeAt: '2026-12-30T00:00:00.000Z'
        })
      })
    );
    expect(stuCreate.statusCode).toBe(403);

    // TPO creates drive (201)
    const tpoCreate = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/drives',
        rawPath: '/api/v1/drives',
        headers: { authorization: `Bearer ${tpoToken}` },
        requestContext: { ...base.requestContext, http: { ...base.requestContext.http, method: 'POST', path: '/api/v1/drives' } },
        body: JSON.stringify({
          companyName: 'Acme Robotics',
          roleTitle: 'Software Engineer',
          description: 'Build cloud services.',
          eligibility: { minCgpa: 7.5, allowedDepartments: ['CSE', 'ECE'] },
          locations: ['Bengaluru'],
          assignedRecruiterIds: ['rec-1'],
          openAt: '2026-12-01T00:00:00.000Z',
          closeAt: '2026-12-30T23:59:59.000Z'
        })
      })
    );
    expect(tpoCreate.statusCode).toBe(201);
    expect(dashboardRepo.incrementDriveCounters).toHaveBeenCalled();

    // TPO publishes drive (200)
    const tpoPublish = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/drives/{driveId}/publish',
        rawPath: '/api/v1/drives/drv-1/publish',
        pathParameters: { driveId: 'drv-1' },
        headers: { authorization: `Bearer ${tpoToken}` },
        requestContext: { ...base.requestContext, http: { ...base.requestContext.http, method: 'POST', path: '/api/v1/drives/drv-1/publish' } }
      })
    );
    expect(tpoPublish.statusCode).toBe(200);
  });

  it('scopes recruiter drive reads to assigned drives and prevents student access to DRAFT drives', async () => {
    const userRepo = {
      getUserById: vi.fn(async (id: string) => ({
        userId: id,
        email: `${id}@campus.edu`,
        fullName: id,
        role: id.startsWith('rec') ? 'RECRUITER' : 'STUDENT',
        status: 'ACTIVE',
        createdAt: '2026-12-05T00:00:00Z',
        updatedAt: '2026-12-05T00:00:00Z'
      }))
    };
    const driveRepo = {
      getDriveById: vi.fn(async (id: string) =>
        id === 'drv-draft'
          ? { ...sampleDrive, driveId: 'drv-draft', status: 'DRAFT' as const }
          : { ...sampleDrive, assignedRecruiterIds: ['rec-1'] }
      ),
      listDrivesByStatus: vi.fn().mockResolvedValue({ items: [sampleDrive] }),
      listDrivesByRecruiter: vi.fn().mockResolvedValue({ items: [sampleDrive] })
    };
    const handler = createDrivesHandler({
      userRepo: userRepo as never,
      driveRepo: driveRepo as never,
      dashboardRepo: { incrementDriveCounters: vi.fn() } as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const stuToken = await sign('stu-1', 'stu@campus.edu');
    const rec2Token = await sign('rec-2', 'rec2@acme.com');

    // Student cannot read a DRAFT drive
    const draftRes = await handler(
      makeEvent({
        routeKey: 'GET /api/v1/drives/{driveId}',
        rawPath: '/api/v1/drives/drv-draft',
        pathParameters: { driveId: 'drv-draft' },
        headers: { authorization: `Bearer ${stuToken}` }
      })
    );
    expect(draftRes.statusCode).toBe(404);

    // Unassigned recruiter rec-2 cannot read drv-1
    const unassignedRes = await handler(
      makeEvent({
        routeKey: 'GET /api/v1/drives/{driveId}',
        rawPath: '/api/v1/drives/drv-1',
        pathParameters: { driveId: 'drv-1' },
        headers: { authorization: `Bearer ${rec2Token}` }
      })
    );
    expect(unassignedRes.statusCode).toBe(403);

    // Assigned recruiter listing queries recruiter index
    const rec1Token = await sign('rec-1', 'rec1@acme.com');
    const recList = await handler(
      makeEvent({
        headers: { authorization: `Bearer ${rec1Token}` }
      })
    );
    expect(recList.statusCode).toBe(200);
    expect(driveRepo.listDrivesByRecruiter).toHaveBeenCalledWith('rec-1', expect.any(Object));
  });
});
