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
  packageRangeLpa?: { min: number; max: number };
  locations: string[];
  requiredDocuments?: string[];
  assignedRecruiterIds?: string[];
  openAt: string;
  closeAt: string;
  status: DriveStatus;
  createdAt?: string;
  updatedAt: string;
}

export interface MobileApplication {
  applicationId: string;
  driveId: string;
  studentId: string;
  companyName?: string;
  roleTitle?: string;
  studentName?: string;
  studentEmail?: string;
  studentDepartment?: string;
  studentCgpa?: number;
  resumeDocId?: string;
  status: ApplicationStatus | 'PENDING_SYNC';
  localSyncState: SyncState;
  coverNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InterviewRound {
  roundId: string;
  applicationId: string;
  driveId: string;
  roundNumber: number;
  title: string;
  scheduledAt: string;
  mode: 'ONLINE' | 'IN_PERSON';
  meetingLinkOrVenue?: string;
  outcome: 'SCHEDULED' | 'PASSED' | 'FAILED' | 'NO_SHOW';
  feedback?: string;
}

export interface OfferRecord {
  applicationId: string;
  driveId: string;
  studentId: string;
  packageLpa: number;
  joiningDate: string;
  offerDocId?: string;
  notes?: string;
  issuedAt: string;
}

export interface ChatMessage {
  messageId: string;
  applicationId: string;
  driveId: string;
  senderUserId: string;
  senderName: string;
  senderRole: 'STUDENT' | 'RECRUITER';
  body: string;
  createdAt: string;
}

export interface ChatConversation {
  applicationId: string;
  driveId: string;
  companyName: string;
  roleTitle: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  applicationStatus: ApplicationStatus;
  assignedRecruiterIds: string[];
  lastMessage?: ChatMessage;
  updatedAt: string;
}

export interface NotificationItem {
  notificationId: string;
  userId: string;
  type?: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  read: boolean;
  createdAt: string;
}

export interface AuditEvent {
  eventId: string;
  actorUserId: string;
  actorRole: Role | 'SYSTEM';
  action: string;
  entityType: string;
  entityId: string;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILED';
  timestamp: string;
}

export interface DashboardSummary {
  totalDrives: number;
  publishedDrives: number;
  statusCounts: Record<ApplicationStatus, number>;
}

export type PaymentStatus =
  | 'CREATED'
  | 'PENDING'
  | 'SUCCESS'
  | 'PAID'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export interface SubscriptionPlan {
  planId: string;
  name: string;
  durationDays: number;
  amountPaise: number;
  currency: 'INR';
  description: string;
  features: string[];
}

export interface SubscriptionRecord {
  userId: string;
  planId: string;
  planName: string;
  durationDays: number;
  status: 'ACTIVE' | 'EXPIRED';
  activatedAt: string;
  expiresAt: string;
  lastTransactionId: string;
  lastOrderId: string;
  updatedAt: string;
}

export interface PaymentOrder {
  orderId: string;
  transactionId?: string;
  userId?: string;
  amountPaise: number;
  currency: string;
  purpose: string;
  planId?: string;
  planName?: string;
  durationDays?: number;
  status: PaymentStatus;
  razorpayKeyId?: string;
  paymentId?: string;
  paymentMethod?: string;
  refundId?: string;
  failureReason?: string;
  activatedAt?: string;
  expiresAt?: string;
  subscription?: SubscriptionRecord | null;
  alreadyVerified?: boolean;
  mode?: 'TEST';
  createdAt: string;
  updatedAt?: string;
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
