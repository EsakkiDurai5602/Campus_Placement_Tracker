import { describe, expect, it } from 'vitest';
import {
  assertCanAccessUserProfile,
  assertPermission,
  assertRecruiterDriveAccess,
  hasPermission
} from '../src/auth/rbac.js';
import { ForbiddenError } from '../src/shared/errors.js';
import type { AuthContext } from '../src/types/domain.js';

const student: AuthContext = {
  userId: 'stu-1',
  email: 's1@campus.edu',
  role: 'STUDENT',
  status: 'ACTIVE',
  tokenUse: 'id'
};

const recruiter: AuthContext = {
  userId: 'rec-1',
  email: 'r1@acme.com',
  role: 'RECRUITER',
  status: 'ACTIVE',
  tokenUse: 'id'
};

const tpo: AuthContext = {
  userId: 'tpo-1',
  email: 'tpo@campus.edu',
  role: 'TPO',
  status: 'ACTIVE',
  tokenUse: 'id'
};

describe('RBAC Authorization Policy', () => {
  it('grants expected permissions per role and denies cross-role actions', () => {
    expect(hasPermission('STUDENT', 'drive:read')).toBe(true);
    expect(hasPermission('STUDENT', 'application:apply')).toBe(true);
    expect(hasPermission('STUDENT', 'drive:create')).toBe(false);
    expect(hasPermission('STUDENT', 'audit:read')).toBe(false);
    expect(hasPermission('STUDENT', 'user:provision')).toBe(false);

    expect(hasPermission('RECRUITER', 'application:review')).toBe(true);
    expect(hasPermission('RECRUITER', 'interview:manage')).toBe(true);
    expect(hasPermission('RECRUITER', 'user:provision')).toBe(false);
    expect(hasPermission('RECRUITER', 'audit:read')).toBe(false);

    expect(hasPermission('TPO', 'drive:create')).toBe(true);
    expect(hasPermission('TPO', 'drive:publish')).toBe(true);
    expect(hasPermission('TPO', 'audit:read')).toBe(true);
    expect(hasPermission('TPO', 'user:provision')).toBe(true);
  });

  it('throws ForbiddenError when student attempts TPO permissions or disabled account acts', () => {
    expect(() => assertPermission(student, 'audit:read')).toThrow(ForbiddenError);
    expect(() => assertPermission(student, 'user:provision')).toThrow(ForbiddenError);
    expect(() =>
      assertPermission({ ...student, status: 'DISABLED' }, 'drive:read')
    ).toThrow(ForbiddenError);
    expect(() => assertPermission(tpo, 'audit:read')).not.toThrow();
  });

  it('prevents IDOR across student user profiles', () => {
    expect(() => assertCanAccessUserProfile(student, 'stu-1')).not.toThrow();
    expect(() => assertCanAccessUserProfile(student, 'stu-2')).toThrow(ForbiddenError);
    expect(() => assertCanAccessUserProfile(tpo, 'stu-2')).not.toThrow();
  });

  it('blocks recruiter from accessing unassigned drives', () => {
    expect(() => assertRecruiterDriveAccess(recruiter, ['rec-1', 'rec-2'])).not.toThrow();
    expect(() => assertRecruiterDriveAccess(recruiter, ['rec-9'])).toThrow(ForbiddenError);
    expect(() => assertRecruiterDriveAccess(tpo, ['rec-9'])).not.toThrow();
    expect(() => assertRecruiterDriveAccess(student, ['rec-1'])).toThrow(ForbiddenError);
  });
});
