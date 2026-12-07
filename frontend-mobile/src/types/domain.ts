export type Role = 'TPO' | 'STUDENT' | 'RECRUITER';

export type DriveStatus = 'DRAFT' | 'PUBLISHED' | 'PAUSED' | 'CLOSED' | 'ARCHIVED';

export type ApplicationStatus =
  | 'APPLIED'
  | 'UNDER_REVIEW'
  | 'SHORTLISTED'
  | 'INTERVIEW_SCHEDULED'
  | 'SELECTED'
  | 'OFFERED'
  | 'REJECTED'
  | 'WITHDRAWN';

export type SyncState = 'PENDING_SYNC' | 'RETRYABLE' | 'CONFLICT' | 'REJECTED' | 'SYNCED';

export interface UserProfile {
  userId: string;
  email: string;
  fullName: string;
  role: Role;
  status: 'ACTIVE' | 'DISABLED';
  department?: string;
  cgpa?: number;
  graduationYear?: number;
  companyName?: string;
}

export interface PlacementDrive {
  driveId: string;
  companyName: string;
  roleTitle: string;
  description: string;
  eligibility: {
    minCgpa: number;
    allowedDepartments: string[];
    graduationYear?: number;
  };
  locations: string[];
  openAt: string;
  closeAt: string;
  status: DriveStatus;
  updatedAt: string;
}

export interface MobileApplication {
  applicationId: string;
  driveId: string;
  studentId: string;
  companyName?: string;
  roleTitle?: string;
  resumeDocId?: string;
  status: ApplicationStatus | 'PENDING_SYNC';
  localSyncState: SyncState;
  coverNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  notificationId: string;
  userId: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface OutboxCommand {
  id: string;
  actorUserId: string;
  entityId: string;
  operationType: 'CREATE_APPLICATION' | 'MARK_NOTIFICATION_READ';
  endpoint: string;
  method: 'POST' | 'PATCH';
  payloadJson: string;
  idempotencyKey: string;
  status: SyncState;
  retryCount: number;
  nextRetryAt: number;
  lastError: string | null;
  createdAt: string;
  schemaVersion: number;
}
