import { randomUUID } from 'node:crypto';
import { assertPermission } from '../auth/rbac.js';
import type { AuditRepository } from '../repositories/auditRepository.js';
import type { UpdateProfileInput, UserRepository } from '../repositories/userRepository.js';
import { ConflictError, NotFoundError } from '../shared/errors.js';
import { decodeCursor, encodeCursor } from '../shared/pagination.js';
import type { AccountStatus, AuthContext, Role, UserProfile } from '../types/domain.js';
import type { CognitoAuthService } from './cognitoAuthService.js';

export class UserService {
  constructor(
    private readonly userRepo: Pick<
      UserRepository,
      'getUserById' | 'createUser' | 'updateProfile' | 'listUsersByRole' | 'updateUserStatus'
    >,
    private readonly auditRepo: Pick<AuditRepository, 'recordEvent' | 'listAuditEvents'>,
    private readonly cognitoAuthService: Pick<CognitoAuthService, 'adminCreateStaffUser'>,
    private readonly cursorSecret: string
  ) {}

  async getMe(actor: AuthContext): Promise<UserProfile> {
    const user = await this.userRepo.getUserById(actor.userId);
    if (!user) {
      throw new NotFoundError('User profile not found.');
    }
    return user;
  }

  async updateMe(
    actor: AuthContext,
    input: UpdateProfileInput,
    requestId: string
  ): Promise<UserProfile> {
    const updated = await this.userRepo.updateProfile(actor.userId, input);
    await this.auditRepo.recordEvent({
      eventId: randomUUID(),
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'USER_PROFILE_UPDATED',
      entityType: 'USER',
      entityId: actor.userId,
      timestamp: new Date().toISOString(),
      requestId,
      outcome: 'SUCCESS',
      diff: { updatedFields: Object.keys(input) }
    });
    return updated;
  }

  async provisionUser(
    actor: AuthContext,
    input: {
      email: string;
      fullName: string;
      role: Extract<Role, 'TPO' | 'RECRUITER'>;
      companyName?: string | undefined;
      password?: string | undefined;
    },
    requestId: string
  ): Promise<UserProfile> {
    assertPermission(actor, 'user:provision');
    const { userSub } = await this.cognitoAuthService.adminCreateStaffUser(
      input.email,
      input.fullName,
      input.role,
      input.password
    );

    return this.userRepo.createUser(
      {
        userId: userSub,
        email: input.email,
        fullName: input.fullName,
        role: input.role,
        companyName: input.companyName
      },
      {
        actorUserId: actor.userId,
        actorRole: actor.role,
        requestId
      }
    );
  }

  async listAuditLogs(
    actor: AuthContext,
    options: { limit: number; cursor?: string | undefined }
  ) {
    assertPermission(actor, 'audit:read');
    const exclusiveStartKey = options.cursor
      ? decodeCursor(options.cursor, this.cursorSecret)
      : undefined;

    const result = await this.auditRepo.listAuditEvents({
      limit: options.limit,
      ...(exclusiveStartKey ? { exclusiveStartKey } : {})
    });

    return {
      items: result.items,
      ...(result.lastEvaluatedKey
        ? { nextCursor: encodeCursor(result.lastEvaluatedKey, this.cursorSecret) }
        : {})
    };
  }

  async listUsers(
    actor: AuthContext,
    options: { role: Role; search?: string | undefined; limit: number; cursor?: string | undefined }
  ) {
    assertPermission(actor, 'user:manage');
    const exclusiveStartKey = options.cursor
      ? decodeCursor(options.cursor, this.cursorSecret)
      : undefined;

    const result = await this.userRepo.listUsersByRole({
      role: options.role,
      search: options.search,
      limit: options.limit,
      ...(exclusiveStartKey ? { exclusiveStartKey } : {})
    });

    return {
      items: result.items,
      ...(result.lastEvaluatedKey
        ? { nextCursor: encodeCursor(result.lastEvaluatedKey, this.cursorSecret) }
        : {})
    };
  }

  async updateUserStatus(
    actor: AuthContext,
    targetUserId: string,
    status: AccountStatus,
    requestId: string
  ): Promise<UserProfile> {
    assertPermission(actor, 'user:manage');
    if (targetUserId === actor.userId && status === 'DISABLED') {
      throw new ConflictError('Admin cannot block their own active account.');
    }
    return this.userRepo.updateUserStatus(targetUserId, status, {
      actorUserId: actor.userId,
      actorRole: actor.role,
      requestId
    });
  }
}
