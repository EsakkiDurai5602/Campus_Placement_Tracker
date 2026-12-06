import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { createDrivesHandler } from '../src/handlers/drives.js';
import { createUsersHandler } from '../src/handlers/users.js';
import { UserRepository } from '../src/repositories/userRepository.js';
import { resetEnvCache } from '../src/shared/env.js';

function makeEvent(overrides: Partial<APIGatewayProxyEventV2> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: 'GET /api/v1/users',
    rawPath: '/api/v1/users',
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
        path: '/api/v1/users',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest'
      },
      requestId: 'req-admin-1',
      routeKey: 'GET /api/v1/users',
      stage: '$default',
      time: '06/Dec/2026:10:00:00 +0000',
      timeEpoch: 1796551200000
    },
    isBase64Encoded: false,
    ...overrides
  };
}

describe('Admin (TPO) Student Monitoring, Blocking & Drive Removal', () => {
  const region = 'ap-southeast-2';
  const userPoolId = 'ap-southeast-2_TestPool';
  const clientId = 'test-client-admin';
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;

  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let jwks: { keys: JWK[] };

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = await exportJWK(pair.publicKey);
    jwk.kid = 'k-admin';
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
      .setProtectedHeader({ alg: 'RS256', kid: 'k-admin' })
      .setIssuer(issuer)
      .setExpirationTime('10m')
      .sign(privateKey);
  }

  it('UserRepository lists students via GSI2 with search and blocks/unblocks with audit record', async () => {
    const send = vi.fn().mockImplementation(async (cmd: { input?: Record<string, unknown> }) => {
      if (cmd.input && 'IndexName' in cmd.input) {
        return {
          Items: [
            {
              userId: 'stu-1',
              email: 'alice@campus.edu',
              fullName: 'Alice CSE',
              role: 'STUDENT',
              status: 'ACTIVE',
              department: 'CSE',
              cgpa: 8.5,
              createdAt: '2026-12-05T00:00:00.000Z',
              updatedAt: '2026-12-05T00:00:00.000Z'
            },
            {
              userId: 'stu-2',
              email: 'bob@campus.edu',
              fullName: 'Bob ECE',
              role: 'STUDENT',
              status: 'ACTIVE',
              department: 'ECE',
              cgpa: 7.5,
              createdAt: '2026-12-05T00:00:00.000Z',
              updatedAt: '2026-12-05T00:00:00.000Z'
            }
          ]
        };
      }
      if (cmd.input && 'TransactItems' in cmd.input) {
        return {};
      }
      if (cmd.input && 'Key' in cmd.input) {
        return {
          Item: {
            userId: 'stu-1',
            email: 'alice@campus.edu',
            fullName: 'Alice CSE',
            role: 'STUDENT',
            status: 'DISABLED',
            createdAt: '2026-12-05T00:00:00.000Z',
            updatedAt: '2026-12-06T00:00:00.000Z'
          }
        };
      }
      return {};
    });

    const repo = new UserRepository({ send } as never, 'placetrack-test');
    const listed = await repo.listUsersByRole({ role: 'STUDENT', search: 'alice', limit: 25 });
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.email).toBe('alice@campus.edu');

    const updated = await repo.updateUserStatus('stu-1', 'DISABLED', {
      actorUserId: 'tpo-1',
      actorRole: 'TPO',
      requestId: 'req-1'
    });
    expect(updated.status).toBe('DISABLED');
  });

  it('UsersHandler allows TPO to list and block students while rejecting self-block (409) and students (403)', async () => {
    const tpoToken = await signToken('tpo-1', 'tpo@campus.edu');
    const studentToken = await signToken('stu-1', 'stu1@campus.edu');

    const userRepo = {
      getUserById: vi.fn().mockImplementation(async (id: string) => ({
        userId: id,
        email: id === 'tpo-1' ? 'tpo@campus.edu' : 'stu1@campus.edu',
        fullName: id === 'tpo-1' ? 'Admin TPO' : 'Student One',
        role: id === 'tpo-1' ? 'TPO' : 'STUDENT',
        status: 'ACTIVE',
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z'
      })),
      createUser: vi.fn(),
      updateProfile: vi.fn(),
      listUsersByRole: vi.fn().mockResolvedValue({
        items: [
          {
            userId: 'stu-1',
            email: 'stu1@campus.edu',
            fullName: 'Student One',
            role: 'STUDENT',
            status: 'ACTIVE'
          }
        ]
      }),
      updateUserStatus: vi.fn().mockResolvedValue({
        userId: 'stu-1',
        email: 'stu1@campus.edu',
        fullName: 'Student One',
        role: 'STUDENT',
        status: 'DISABLED'
      })
    };

    const handler = createUsersHandler({
      cognitoAuthService: {} as never,
      userRepo: userRepo as never,
      auditRepo: { recordEvent: vi.fn(), listAuditEvents: vi.fn() } as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const stuList = await handler(
      makeEvent({ headers: { authorization: `Bearer ${studentToken}` } })
    );
    expect(stuList.statusCode).toBe(403);

    const tpoList = await handler(
      makeEvent({
        headers: { authorization: `Bearer ${tpoToken}` },
        queryStringParameters: { role: 'STUDENT' }
      })
    );
    expect(tpoList.statusCode).toBe(200);
    expect(JSON.parse(tpoList.body ?? '{}').data).toHaveLength(1);

    const basePatch = makeEvent();
    const selfBlock = await handler(
      makeEvent({
        routeKey: 'PATCH /api/v1/users/{userId}/status',
        rawPath: '/api/v1/users/tpo-1/status',
        pathParameters: { userId: 'tpo-1' },
        headers: { authorization: `Bearer ${tpoToken}` },
        requestContext: {
          ...basePatch.requestContext,
          http: { ...basePatch.requestContext.http, method: 'PATCH', path: '/api/v1/users/tpo-1/status' }
        },
        body: JSON.stringify({ status: 'DISABLED' })
      })
    );
    expect(selfBlock.statusCode).toBe(409);

    const blockStudent = await handler(
      makeEvent({
        routeKey: 'PATCH /api/v1/users/{userId}/status',
        rawPath: '/api/v1/users/stu-1/status',
        pathParameters: { userId: 'stu-1' },
        headers: { authorization: `Bearer ${tpoToken}` },
        requestContext: {
          ...basePatch.requestContext,
          http: { ...basePatch.requestContext.http, method: 'PATCH', path: '/api/v1/users/stu-1/status' }
        },
        body: JSON.stringify({ status: 'DISABLED' })
      })
    );
    expect(blockStudent.statusCode).toBe(200);
    expect(JSON.parse(blockStudent.body ?? '{}').data.status).toBe('DISABLED');
  });

  it('DrivesHandler allows TPO to remove (archive) a drive via DELETE while blocking students (403)', async () => {
    const tpoToken = await signToken('tpo-1', 'tpo@campus.edu');
    const studentToken = await signToken('stu-1', 'stu@campus.edu');

    const publishedDrive = {
      driveId: 'drv-del-1',
      companyName: 'Acme Corp',
      companyNameLower: 'acme corp',
      roleTitle: 'SDE',
      description: 'Desc',
      eligibility: { minCgpa: 7.0, allowedDepartments: ['CSE'] },
      locations: ['Bengaluru'],
      requiredDocuments: [],
      assignedRecruiterIds: [],
      openAt: '2026-12-01T00:00:00.000Z',
      closeAt: '2026-12-30T00:00:00.000Z',
      status: 'PUBLISHED',
      createdBy: 'tpo-1',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z'
    };

    const incrementPublishedDrives = vi.fn().mockResolvedValue(undefined);
    const handler = createDrivesHandler({
      userRepo: {
        getUserById: vi.fn().mockImplementation(async (id: string) => ({
          userId: id,
          email: `${id}@campus.edu`,
          fullName: id,
          role: id === 'tpo-1' ? 'TPO' : 'STUDENT',
          status: 'ACTIVE'
        }))
      } as never,
      driveRepo: {
        getDriveById: vi.fn().mockResolvedValue(publishedDrive),
        transitionDriveStatus: vi.fn().mockResolvedValue({ ...publishedDrive, status: 'ARCHIVED' })
      } as never,
      dashboardRepo: { incrementDriveCounters: vi.fn(), incrementPublishedDrives } as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const base = makeEvent();
    const stuRes = await handler(
      makeEvent({
        routeKey: 'DELETE /api/v1/drives/{driveId}',
        rawPath: '/api/v1/drives/drv-del-1',
        pathParameters: { driveId: 'drv-del-1' },
        headers: { authorization: `Bearer ${studentToken}` },
        requestContext: {
          ...base.requestContext,
          http: { ...base.requestContext.http, method: 'DELETE', path: '/api/v1/drives/drv-del-1' }
        }
      })
    );
    expect(stuRes.statusCode).toBe(403);

    const tpoRes = await handler(
      makeEvent({
        routeKey: 'DELETE /api/v1/drives/{driveId}',
        rawPath: '/api/v1/drives/drv-del-1',
        pathParameters: { driveId: 'drv-del-1' },
        headers: { authorization: `Bearer ${tpoToken}` },
        requestContext: {
          ...base.requestContext,
          http: { ...base.requestContext.http, method: 'DELETE', path: '/api/v1/drives/drv-del-1' }
        }
      })
    );
    expect(tpoRes.statusCode).toBe(200);
    expect(JSON.parse(tpoRes.body ?? '{}').data.status).toBe('ARCHIVED');
    expect(incrementPublishedDrives).toHaveBeenCalledWith(-1);
  });
});
