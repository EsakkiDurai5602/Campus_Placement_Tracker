import { describe, expect, it, beforeEach } from 'vitest';
import { getEnv, resetEnvCache } from '../src/shared/env.js';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError
} from '../src/shared/errors.js';
import { redactSensitive, createLogger } from '../src/shared/logger.js';
import { decodeCursor, encodeCursor } from '../src/shared/pagination.js';
import { jsonError, jsonSuccess, resolveCorsOrigin } from '../src/shared/response.js';

describe('Shared utilities', () => {
  beforeEach(() => {
    resetEnvCache();
  });

  describe('env validation', () => {
    it('parses valid required environment variables', () => {
      const env = getEnv({
        APP_ENV: 'dev',
        AWS_REGION: 'ap-south-1',
        DYNAMODB_TABLE_NAME: 'placetrack-dev-data',
        COGNITO_USER_POOL_ID: 'ap-south-1_abc123',
        COGNITO_CLIENT_ID: 'client123',
        ALLOWED_WEB_ORIGINS: 'http://localhost:3000,https://app.placetrack.example',
        CURSOR_SIGNING_SALT: 'test-cursor-salt-1234'
      });
      expect(env.APP_ENV).toBe('dev');
      expect(env.AWS_REGION).toBe('ap-south-1');
      expect(env.ALLOWED_WEB_ORIGINS).toEqual([
        'http://localhost:3000',
        'https://app.placetrack.example'
      ]);
    });

    it('throws when required environment variables are missing', () => {
      expect(() => getEnv({ APP_ENV: 'dev' })).toThrow();
    });
  });

  describe('error taxonomy & response envelope', () => {
    it('maps AppError subclasses to expected HTTP status codes', () => {
      expect(new BadRequestError('bad').statusCode).toBe(400);
      expect(new UnauthorizedError().statusCode).toBe(401);
      expect(new ForbiddenError().statusCode).toBe(403);
      expect(new NotFoundError().statusCode).toBe(404);
      expect(new ConflictError('dup').statusCode).toBe(409);
      expect(new TooManyRequestsError().statusCode).toBe(429);
      expect(new AppError('INTERNAL_ERROR', 'oops', 500).statusCode).toBe(500);
    });

    it('never leaks internal non-AppError messages in 500 JSON responses', () => {
      const res = jsonError(
        new Error('DynamoDB ARN arn:aws:dynamodb:ap-south-1:123456789012:table/secret failed'),
        'req-1',
        'http://localhost:3000',
        ['http://localhost:3000']
      );
      expect(res.statusCode).toBe(500);
      const parsed = JSON.parse(res.body ?? '{}');
      expect(parsed.success).toBe(false);
      expect(parsed.error.code).toBe('INTERNAL_ERROR');
      expect(parsed.error.message).toBe('An unexpected error occurred.');
      expect(parsed.error.requestId).toBe('req-1');
      expect(res.headers?.['X-Content-Type-Options']).toBe('nosniff');
      expect(res.headers?.['Access-Control-Allow-Origin']).toBe('http://localhost:3000');
    });

    it('omits wildcard CORS for disallowed origins and formats success envelope', () => {
      expect(resolveCorsOrigin('https://evil.example', ['http://localhost:3000'])).toBeNull();
      const res = jsonSuccess(
        { ok: true },
        { requestId: 'req-2' },
        201,
        'https://evil.example',
        ['http://localhost:3000']
      );
      expect(res.statusCode).toBe(201);
      expect(res.headers?.['Access-Control-Allow-Origin']).toBeUndefined();
      expect(JSON.parse(res.body ?? '{}')).toEqual({
        success: true,
        data: { ok: true },
        meta: { requestId: 'req-2' }
      });
    });
  });

  describe('pagination cursor', () => {
    const secret = 'test-cursor-secret-32-chars-min!!';

    it('roundtrips a DynamoDB LastEvaluatedKey safely', () => {
      const key = { PK: 'AUDIT#ALL', SK: '2026-12-05T00:00:00Z#evt-1' };
      const cursor = encodeCursor(key, secret);
      expect(cursor).not.toContain('AUDIT#ALL');
      expect(decodeCursor(cursor, secret)).toEqual(key);
    });

    it('rejects tampered or malformed cursors with BadRequestError', () => {
      const key = { PK: 'DRIVE#1', SK: 'META' };
      const cursor = encodeCursor(key, secret);
      const tampered = cursor.slice(0, -2) + 'xx';
      expect(() => decodeCursor(tampered, secret)).toThrow(BadRequestError);
      expect(() => decodeCursor('not-valid-base64', secret)).toThrow(BadRequestError);
    });
  });

  describe('logger redaction', () => {
    it('redacts sensitive fields recursively', () => {
      const redacted = redactSensitive({
        email: 'student@college.edu',
        otp: '123456',
        accessToken: 'jwt.token.here',
        nested: {
          refreshToken: 'ref-secret',
          signedUrl: 'https://s3.amazonaws.com/signed'
        }
      }) as Record<string, unknown>;
      expect(redacted.email).toBe('student@college.edu');
      expect(redacted.otp).toBe('[REDACTED]');
      expect(redacted.accessToken).toBe('[REDACTED]');
      expect((redacted.nested as Record<string, unknown>).refreshToken).toBe('[REDACTED]');
      expect((redacted.nested as Record<string, unknown>).signedUrl).toBe('[REDACTED]');

      const logger = createLogger('req-log-1');
      expect(() => logger.info('auth.login', { otp: '999999' })).not.toThrow();
    });
  });
});
