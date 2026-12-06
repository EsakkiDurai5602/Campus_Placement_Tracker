import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { createDocumentsHandler } from '../src/handlers/documents.js';
import {
  buildSafeS3Key,
  sanitizeFilename,
  validateFileMagicBytes
} from '../src/services/fileValidation.js';
import { resetEnvCache } from '../src/shared/env.js';
import { BadRequestError } from '../src/shared/errors.js';

function buildMultipartBody(
  boundary: string,
  fieldName: string,
  filename: string,
  contentType: string,
  content: Buffer,
  extraFields: Record<string, string> = {}
): Buffer {
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(extraFields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
        'utf8'
      )
    );
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
      'utf8'
    )
  );
  parts.push(content);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
  return Buffer.concat(parts);
}

function makeEvent(overrides: Partial<APIGatewayProxyEventV2> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: 'POST /api/v1/documents/upload',
    rawPath: '/api/v1/documents/upload',
    rawQueryString: '',
    headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' },
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-1',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: {
        method: 'POST',
        path: '/api/v1/documents/upload',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest'
      },
      requestId: 'req-doc-1',
      routeKey: 'POST /api/v1/documents/upload',
      stage: '$default',
      time: '05/Dec/2026:12:00:00 +0000',
      timeEpoch: 1796472000000
    },
    isBase64Encoded: false,
    ...overrides
  };
}

describe('Private S3 Documents, Multer 5 MB Upload & Pre-Signed Access', () => {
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
    process.env.APP_ENV = 'dev';
    process.env.AWS_REGION = region;
    process.env.DYNAMODB_TABLE_NAME = 'placetrack-dev-data';
    process.env.DOCUMENTS_BUCKET_NAME = 'placetrack-dev-documents';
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

  it('sanitizes filenames and validates PDF/JPEG/PNG magic bytes strictly', () => {
    expect(sanitizeFilename('../../etc/passwd/My Resume (Final)!.pdf')).toBe(
      'My_Resume__Final__.pdf'
    );
    expect(buildSafeS3Key('dev', 'stu-1', 'doc-1', '../resume.pdf')).toBe(
      'dev/users/stu-1/doc-1/resume.pdf'
    );

    expect(
      validateFileMagicBytes(Buffer.from('%PDF-1.7\n...'), 'application/pdf', 'resume.pdf')
    ).toBe('application/pdf');
    expect(
      validateFileMagicBytes(
        Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]),
        'image/jpeg',
        'photo.jpg'
      )
    ).toBe('image/jpeg');
    expect(
      validateFileMagicBytes(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        'image/png',
        'id.png'
      )
    ).toBe('image/png');

    // Spoofed SVG disguised as PDF must fail
    expect(() =>
      validateFileMagicBytes(
        Buffer.from('<svg onload="alert(1)">'),
        'application/pdf',
        'evil.pdf'
      )
    ).toThrow(BadRequestError);

    // Executable disguised as PNG must fail
    expect(() =>
      validateFileMagicBytes(Buffer.from('MZ\x90\x00'), 'image/png', 'virus.png')
    ).toThrow(BadRequestError);
  });

  it('uploads valid PDF via Lambda-compatible Multer memory storage to private S3 and rejects spoofed/oversized files', async () => {
    const s3Client = { send: vi.fn().mockResolvedValue({}) };
    const docRepo = {
      saveDocument: vi.fn().mockImplementation(async (doc) => doc),
      getDocumentById: vi.fn(),
      markDocumentCompleted: vi.fn()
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

    const handler = createDocumentsHandler({
      s3Client: s3Client as never,
      signUrl: vi.fn().mockResolvedValue('https://s3.signed.example/put'),
      docRepo: docRepo as never,
      userRepo: userRepo as never,
      driveRepo: { getDriveById: vi.fn() } as never,
      applicationRepo: { getApplicationById: vi.fn() } as never,
      auditRepo: { recordEvent: vi.fn().mockResolvedValue(undefined) } as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const token = await sign('stu-1', 's1@campus.edu');
    const boundary = '----PlaceTrackBoundary123';

    // Valid PDF upload via Multer
    const validBody = buildMultipartBody(
      boundary,
      'file',
      'resume.pdf',
      'application/pdf',
      Buffer.from('%PDF-1.7\nValid resume content'),
      { purpose: 'RESUME' }
    );
    const okRes = await handler(
      makeEvent({
        headers: {
          origin: 'http://localhost:3000',
          authorization: `Bearer ${token}`,
          'content-type': `multipart/form-data; boundary=${boundary}`
        },
        body: validBody.toString('base64'),
        isBase64Encoded: true
      })
    );
    expect(okRes.statusCode).toBe(201);
    const parsed = JSON.parse(okRes.body ?? '{}');
    expect(parsed.data.s3Key).toMatch(/^dev\/users\/stu-1\/.*\/resume\.pdf$/);
    expect(parsed.data.status).toBe('READY');
    expect(s3Client.send).toHaveBeenCalledTimes(1);

    // Spoofed HTML file disguised as .pdf -> 400
    const spoofBody = buildMultipartBody(
      boundary,
      'file',
      'fake.pdf',
      'application/pdf',
      Buffer.from('<html><script>alert(1)</script></html>'),
      { purpose: 'RESUME' }
    );
    const spoofRes = await handler(
      makeEvent({
        headers: {
          origin: 'http://localhost:3000',
          authorization: `Bearer ${token}`,
          'content-type': `multipart/form-data; boundary=${boundary}`
        },
        body: spoofBody.toString('base64'),
        isBase64Encoded: true
      })
    );
    expect(spoofRes.statusCode).toBe(400);

    // Oversized > 5 MB -> 400
    const bigBuf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(5 * 1024 * 1024 + 64, 65)]);
    const bigBody = buildMultipartBody(
      boundary,
      'file',
      'huge.pdf',
      'application/pdf',
      bigBuf,
      { purpose: 'RESUME' }
    );
    const bigRes = await handler(
      makeEvent({
        headers: {
          origin: 'http://localhost:3000',
          authorization: `Bearer ${token}`,
          'content-type': `multipart/form-data; boundary=${boundary}`
        },
        body: bigBody.toString('base64'),
        isBase64Encoded: true
      })
    );
    expect(bigRes.statusCode).toBe(400);
  });

  it('supports pre-signed upload-url, HeadObject completion, and enforces download authorization', async () => {
    const s3Client = {
      send: vi.fn().mockResolvedValue({
        ContentLength: 2048,
        ContentType: 'application/pdf'
      })
    };
    const docRecord = {
      documentId: 'doc-1',
      ownerUserId: 'stu-1',
      purpose: 'RESUME',
      relatedEntityId: 'app-1',
      s3Key: 'dev/users/stu-1/doc-1/resume.pdf',
      filename: 'resume.pdf',
      contentType: 'application/pdf',
      sizeBytes: 2048,
      status: 'READY' as const,
      createdAt: '2026-12-05T00:00:00Z'
    };
    const docRepo = {
      saveDocument: vi.fn().mockImplementation(async (d) => d),
      getDocumentById: vi.fn().mockResolvedValue(docRecord),
      markDocumentCompleted: vi.fn().mockResolvedValue(docRecord)
    };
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
    const applicationRepo = {
      getApplicationById: vi.fn().mockResolvedValue({
        applicationId: 'app-1',
        driveId: 'drv-1',
        studentId: 'stu-1'
      })
    };
    const driveRepo = {
      getDriveById: vi.fn().mockResolvedValue({
        driveId: 'drv-1',
        assignedRecruiterIds: ['rec-1']
      })
    };

    const signUrl = vi.fn().mockResolvedValue('https://s3.signed.example/url');
    const handler = createDocumentsHandler({
      s3Client: s3Client as never,
      signUrl,
      docRepo: docRepo as never,
      userRepo: userRepo as never,
      driveRepo: driveRepo as never,
      applicationRepo: applicationRepo as never,
      auditRepo: { recordEvent: vi.fn().mockResolvedValue(undefined) } as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const stu1Token = await sign('stu-1', 's1@campus.edu');
    const stu2Token = await sign('stu-2', 's2@campus.edu');
    const rec1Token = await sign('rec-1', 'r1@acme.com');
    const rec2Token = await sign('rec-2', 'r2@other.com');

    // Request pre-signed upload URL -> 201
    const upUrlRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/documents/upload-url',
        rawPath: '/api/v1/documents/upload-url',
        headers: { authorization: `Bearer ${stu1Token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          filename: 'resume.pdf',
          contentType: 'application/pdf',
          sizeBytes: 2048,
          purpose: 'RESUME',
          relatedEntityId: 'app-1'
        })
      })
    );
    expect(upUrlRes.statusCode).toBe(201);

    // Complete upload -> 200
    const completeRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/documents/{documentId}/complete',
        rawPath: '/api/v1/documents/doc-1/complete',
        pathParameters: { documentId: 'doc-1' },
        headers: { authorization: `Bearer ${stu1Token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ sha256: 'a'.repeat(64) })
      })
    );
    expect(completeRes.statusCode).toBe(200);

    // Another student stu-2 blocked from downloading stu-1's resume (403)
    const idorRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/documents/{documentId}/download-url',
        rawPath: '/api/v1/documents/doc-1/download-url',
        pathParameters: { documentId: 'doc-1' },
        headers: { authorization: `Bearer ${stu2Token}` }
      })
    );
    expect(idorRes.statusCode).toBe(403);

    // Unassigned recruiter rec-2 blocked (403)
    const unrecRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/documents/{documentId}/download-url',
        rawPath: '/api/v1/documents/doc-1/download-url',
        pathParameters: { documentId: 'doc-1' },
        headers: { authorization: `Bearer ${rec2Token}` }
      })
    );
    expect(unrecRes.statusCode).toBe(403);

    // Assigned recruiter rec-1 allowed -> short-lived pre-signed GET URL
    const recRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/documents/{documentId}/download-url',
        rawPath: '/api/v1/documents/doc-1/download-url',
        pathParameters: { documentId: 'doc-1' },
        headers: { authorization: `Bearer ${rec1Token}` }
      })
    );
    expect(recRes.statusCode).toBe(200);
    expect(JSON.parse(recRes.body ?? '{}').data.downloadUrl).toBe('https://s3.signed.example/url');

    // Assigned recruiter can also download pre-uploaded unlinked resume when application references resumeDocId
    docRepo.getDocumentById.mockResolvedValueOnce({
      documentId: 'doc-unlinked',
      ownerUserId: 'stu-1',
      purpose: 'RESUME',
      s3Key: 'dev/users/stu-1/doc-unlinked/resume.pdf',
      filename: 'resume.pdf',
      contentType: 'application/pdf',
      sizeBytes: 2048,
      status: 'READY',
      createdAt: '2026-12-05T00:00:00Z'
    });
    applicationRepo.getApplicationById.mockResolvedValueOnce({
      applicationId: 'app-1',
      driveId: 'drv-1',
      studentId: 'stu-1',
      resumeDocId: 'doc-unlinked'
    });
    const fallbackRecRes = await handler(
      makeEvent({
        routeKey: 'POST /api/v1/documents/{documentId}/download-url',
        rawPath: '/api/v1/documents/doc-unlinked/download-url',
        pathParameters: { documentId: 'doc-unlinked' },
        headers: { authorization: `Bearer ${rec1Token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ applicationId: 'app-1' })
      })
    );
    expect(fallbackRecRes.statusCode).toBe(200);
  });
});
