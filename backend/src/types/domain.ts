export type Role = 'TPO' | 'STUDENT' | 'RECRUITER';

export type AccountStatus = 'ACTIVE' | 'DISABLED';

export type Permission =
  | 'drive:create'
  | 'drive:update'
  | 'drive:publish'
  | 'drive:close'
  | 'drive:delete'
  | 'drive:read'
  | 'application:apply'
  | 'application:read'
  | 'application:review'
  | 'interview:manage'
  | 'offer:issue'
  | 'dashboard:read'
  | 'audit:read'
  | 'user:provision'
  | 'user:manage'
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
  isSynthetic?: boolean;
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

export type DriveStatus = 'DRAFT' | 'PUBLISHED' | 'PAUSED' | 'CLOSED' | 'ARCHIVED';

export interface DriveEligibility {
  minCgpa: number;
  allowedDepartments: string[];
  graduationYear?: number | undefined;
}

export interface PlacementDrive {
  driveId: string;
  companyName: string;
  companyNameLower: string;
  roleTitle: string;
  description: string;
  eligibility: DriveEligibility;
  packageRangeLpa?: { min: number; max: number };
  locations: string[];
  requiredDocuments: string[];
  assignedRecruiterIds: string[];
  openAt: string;
  closeAt: string;
  status: DriveStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  isSynthetic?: boolean;
}

export type ApplicationStatus =
  | 'APPLIED'
  | 'UNDER_REVIEW'
  | 'SHORTLISTED'
  | 'INTERVIEW_SCHEDULED'
  | 'SELECTED'
  | 'OFFERED'
  | 'REJECTED'
  | 'WITHDRAWN';

export interface Application {
  applicationId: string;
  driveId: string;
  studentId: string;
  studentEmail: string;
  studentName: string;
  studentDepartment?: string | undefined;
  studentCgpa?: number | undefined;
  status: ApplicationStatus;
  resumeDocId?: string | undefined;
  coverNote?: string | undefined;
  createdAt: string;
  updatedAt: string;
  isSynthetic?: boolean | undefined;
}

export type InterviewMode = 'ONLINE' | 'IN_PERSON';
export type InterviewOutcome = 'SCHEDULED' | 'PASSED' | 'FAILED' | 'NO_SHOW';

export interface InterviewRound {
  roundId: string;
  applicationId: string;
  driveId: string;
  roundNumber: number;
  title: string;
  scheduledAt: string;
  mode: InterviewMode;
  meetingLinkOrVenue?: string;
  outcome: InterviewOutcome;
  feedback?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface OfferRecord {
  applicationId: string;
  driveId: string;
  studentId: string;
  packageLpa: number;
  joiningDate: string;
  offerDocId?: string;
  notes?: string;
  issuedBy: string;
  issuedAt: string;
}

export interface ChatMessage {
  messageId: string;
  applicationId: string;
  driveId: string;
  senderUserId: string;
  senderName: string;
  senderRole: Extract<Role, 'STUDENT' | 'RECRUITER'>;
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
  lastMessage?: ChatMessage | undefined;
  updatedAt: string;
}

export interface NotificationItem {
  notificationId: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  read: boolean;
  createdAt: string;
}

export interface DashboardSummary {
  totalDrives: number;
  publishedDrives: number;
  statusCounts: Record<ApplicationStatus, number>;
}

export interface DailyMetric {
  date: string;
  drivesCreated: number;
  applicationsSubmitted: number;
}

export type DocumentPurpose = 'RESUME' | 'OFFER_LETTER' | 'CERTIFICATE';

export interface DocumentRecord {
  documentId: string;
  ownerUserId: string;
  purpose: DocumentPurpose;
  relatedEntityId?: string | undefined;
  s3Key: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  sha256?: string | undefined;
  status: 'PENDING_UPLOAD' | 'READY';
  createdAt: string;
  updatedAt?: string | undefined;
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
  transactionId?: string | undefined;
  userId: string;
  amountPaise: number;
  currency: string;
  purpose: string;
  planId?: string | undefined;
  planName?: string | undefined;
  durationDays?: number | undefined;
  status: PaymentStatus;
  paymentId?: string | undefined;
  paymentMethod?: string | undefined;
  refundId?: string | undefined;
  failureReason?: string | undefined;
  activatedAt?: string | undefined;
  expiresAt?: string | undefined;
  idempotencyKey?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

