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
  createdAt: string;
  updatedAt: string;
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
  requiredDocuments: string[];
  assignedRecruiterIds: string[];
  openAt: string;
  closeAt: string;
  status: DriveStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Application {
  applicationId: string;
  driveId: string;
  studentId: string;
  companyName?: string;
  roleTitle?: string;
  studentEmail: string;
  studentName: string;
  studentDepartment?: string;
  studentCgpa?: number;
  status: ApplicationStatus;
  resumeDocId?: string;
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

export interface DocumentRecord {
  documentId: string;
  ownerUserId: string;
  purpose: 'RESUME' | 'OFFER_LETTER' | 'CERTIFICATE';
  s3Key: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  status: 'PENDING_UPLOAD' | 'READY';
  createdAt: string;
}

export interface PaymentOrder {
  orderId: string;
  amountPaise: number;
  currency: string;
  purpose: string;
  status: 'CREATED' | 'PAID' | 'FAILED' | 'REFUND_PENDING' | 'REFUNDED';
  razorpayKeyId?: string;
  paymentId?: string;
  refundId?: string;
  mode?: 'TEST';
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

export interface AuditEvent {
  eventId: string;
  actorUserId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  timestamp: string;
  outcome: string;
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta: {
    requestId: string;
    nextCursor?: string;
  };
}
