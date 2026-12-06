import { describe, expect, it } from 'vitest';
import { InMemoryRateLimiter } from '../src/shared/rateLimiter.js';
import { TooManyRequestsError } from '../src/shared/errors.js';
import { loginStartSchema, signupSchema } from '../src/validation/authSchemas.js';
import { createDriveSchema } from '../src/validation/driveSchemas.js';

describe('Security Controls: Rate Limiting, NoSQL Injection & Payload Validation', () => {
  it('blocks NoSQL operator objects in email/text inputs via Zod strict schemas', () => {
    expect(() =>
      loginStartSchema.parse({ email: { $ne: '' } })
    ).toThrow();

    expect(() =>
      signupSchema.parse({
        email: 'student@campus.edu',
        fullName: 'Alice',
        role: 'TPO' // privilege escalation
      })
    ).toThrow();
  });

  it('rejects oversized or malformed drive payloads and script-only edge values safely', () => {
    expect(() =>
      createDriveSchema.parse({
        companyName: 'A', // too short
        roleTitle: 'SDE',
        description: 'ok',
        eligibility: { minCgpa: 12, allowedDepartments: [] },
        locations: [],
        openAt: 'not-a-date',
        closeAt: 'not-a-date'
      })
    ).toThrow();
  });

  it('enforces per-key rate limits and throws 429 TooManyRequestsError', () => {
    let now = 1000;
    const limiter = new InMemoryRateLimiter(3, 60_000, () => now);

    expect(() => limiter.consume('ip:127.0.0.1')).not.toThrow();
    expect(() => limiter.consume('ip:127.0.0.1')).not.toThrow();
    expect(() => limiter.consume('ip:127.0.0.1')).not.toThrow();
    expect(() => limiter.consume('ip:127.0.0.1')).toThrow(TooManyRequestsError);

    // Different key is isolated
    expect(() => limiter.consume('ip:10.0.0.2')).not.toThrow();

    // Window expires -> resets cleanly
    now += 61_000;
    expect(() => limiter.consume('ip:127.0.0.1')).not.toThrow();
  });

  it('blocks XSS script tags, javascript URIs, and inline event handlers in text inputs', () => {
    expect(() =>
      signupSchema.parse({
        email: 'student@campus.edu',
        fullName: '<script>alert(1)</script>'
      })
    ).toThrow(/Unsafe HTML or script content/);

    expect(() =>
      createDriveSchema.parse({
        companyName: 'Acme Corp',
        roleTitle: 'SDE',
        description: 'Visit javascript:alert(1) or <img onerror=alert(1)>',
        eligibility: { minCgpa: 7, allowedDepartments: ['CSE'] },
        locations: ['Bengaluru'],
        openAt: '2026-12-01T00:00:00.000Z',
        closeAt: '2026-12-30T00:00:00.000Z'
      })
    ).toThrow(/Unsafe HTML or script content/);
  });
});
