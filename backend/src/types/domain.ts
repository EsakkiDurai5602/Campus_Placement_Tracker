export type Role = 'TPO' | 'STUDENT' | 'RECRUITER';

export type AccountStatus = 'ACTIVE' | 'DISABLED';

export type Permission =
  | 'drive:create'
  | 'drive:update'
  | 'drive:publish'
  | 'drive:close'
  | 'drive:read'
  | 'application:apply'
  | 'application:read'
  | 'application:review'
  | 'interview:manage'
  | 'offer:issue'
  | 'dashboard:read'
  | 'audit:read'
  | 'user:provision'
  | 'document:upload'
  | 'document:download'
  | 'notification:read'
  | 'payment:manage';

export interface UserProfile {
  userId: string;
  email: string;
  fullName: string;
  role: Role;
  status: AccountStatus;
  department?: string;
  cgpa?: number;
  graduationYear?: number;
  companyName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthContext {
  userId: string;
  email: string;
  role: Role;
  status: AccountStatus;
  tokenUse: 'id' | 'access';
}

export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'FAILURE';

export interface AuditEvent {
  eventId: string;
  actorUserId: string;
  actorRole: Role | 'SYSTEM' | 'ANONYMOUS';
  action: string;
  entityType: string;
  entityId: string;
  timestamp: string;
  requestId: string;
  outcome: AuditOutcome;
  diff?: Record<string, unknown>;
}
