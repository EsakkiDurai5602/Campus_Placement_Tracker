import { ForbiddenError } from '../shared/errors.js';
import type { AuthContext, Permission, Role } from '../types/domain.js';

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  STUDENT: new Set<Permission>([
    'drive:read',
    'application:apply',
    'application:read',
    'document:upload',
    'document:download',
    'notification:read',
    'payment:manage'
  ]),
  RECRUITER: new Set<Permission>([
    'drive:read',
    'application:read',
    'application:review',
    'interview:manage',
    'offer:issue',
    'document:download',
    'notification:read'
  ]),
  TPO: new Set<Permission>([
    'drive:create',
    'drive:update',
    'drive:publish',
    'drive:close',
    'drive:delete',
    'drive:read',
    'application:read',
    'application:review',
    'interview:manage',
    'offer:issue',
    'dashboard:read',
    'audit:read',
    'user:provision',
    'user:manage',
    'document:upload',
    'document:download',
    'notification:read',
    'payment:manage'
  ])
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/**
 * Enforces active account status and role-based permission on the backend.
 */
export function assertPermission(actor: AuthContext, permission: Permission): void {
  if (actor.status !== 'ACTIVE') {
    throw new ForbiddenError('Account is disabled.');
  }
  if (!hasPermission(actor.role, permission)) {
    throw new ForbiddenError();
  }
}

/**
 * Prevents IDOR when reading or updating user profiles.
 */
export function assertCanAccessUserProfile(actor: AuthContext, targetUserId: string): void {
  if (actor.status !== 'ACTIVE') {
    throw new ForbiddenError('Account is disabled.');
  }
  if (actor.role === 'TPO') {
    return;
  }
  if (actor.userId !== targetUserId) {
    throw new ForbiddenError();
  }
}

/**
 * Ensures recruiters can access only drives explicitly assigned to their account.
 */
export function assertRecruiterDriveAccess(
  actor: AuthContext,
  assignedRecruiterIds: readonly string[]
): void {
  if (actor.status !== 'ACTIVE') {
    throw new ForbiddenError('Account is disabled.');
  }
  if (actor.role === 'TPO') {
    return;
  }
  if (actor.role === 'RECRUITER' && assignedRecruiterIds.includes(actor.userId)) {
    return;
  }
  throw new ForbiddenError('You are not assigned to this placement drive.');
}
