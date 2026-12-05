import { ConflictError, ForbiddenError } from '../shared/errors.js';
import type { ApplicationStatus, DriveStatus, Role } from '../types/domain.js';

const DRIVE_TRANSITIONS: Record<DriveStatus, ReadonlySet<DriveStatus>> = {
  DRAFT: new Set<DriveStatus>(['PUBLISHED', 'ARCHIVED']),
  PUBLISHED: new Set<DriveStatus>(['PAUSED', 'CLOSED', 'ARCHIVED']),
  PAUSED: new Set<DriveStatus>(['PUBLISHED', 'CLOSED', 'ARCHIVED']),
  CLOSED: new Set<DriveStatus>(['ARCHIVED']),
  ARCHIVED: new Set<DriveStatus>([])
};

const APPLICATION_TRANSITIONS: Record<ApplicationStatus, ReadonlySet<ApplicationStatus>> = {
  APPLIED: new Set<ApplicationStatus>(['UNDER_REVIEW', 'SHORTLISTED', 'REJECTED', 'WITHDRAWN']),
  UNDER_REVIEW: new Set<ApplicationStatus>([
    'SHORTLISTED',
    'INTERVIEW_SCHEDULED',
    'REJECTED',
    'WITHDRAWN'
  ]),
  SHORTLISTED: new Set<ApplicationStatus>([
    'INTERVIEW_SCHEDULED',
    'SELECTED',
    'REJECTED',
    'WITHDRAWN'
  ]),
  INTERVIEW_SCHEDULED: new Set<ApplicationStatus>(['SELECTED', 'REJECTED', 'WITHDRAWN']),
  SELECTED: new Set<ApplicationStatus>(['OFFERED', 'REJECTED']),
  OFFERED: new Set<ApplicationStatus>([]),
  REJECTED: new Set<ApplicationStatus>([]),
  WITHDRAWN: new Set<ApplicationStatus>([])
};

export function canTransitionDrive(from: DriveStatus, to: DriveStatus): boolean {
  return DRIVE_TRANSITIONS[from].has(to);
}

export function assertDriveTransition(from: DriveStatus, to: DriveStatus, role: Role): void {
  if (role !== 'TPO') {
    throw new ForbiddenError('Only TPO users may change placement drive status.');
  }
  if (!canTransitionDrive(from, to)) {
    throw new ConflictError(`Invalid drive status transition from ${from} to ${to}.`);
  }
}

export function canTransitionApplication(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return APPLICATION_TRANSITIONS[from].has(to);
}

/**
 * Enforces explicit role and state-machine rules for application status updates.
 */
export function assertApplicationTransition(
  from: ApplicationStatus,
  to: ApplicationStatus,
  role: Role,
  isOwningStudent: boolean
): void {
  if (to === 'WITHDRAWN') {
    if (role !== 'STUDENT' || !isOwningStudent) {
      throw new ForbiddenError('Only the owning student may withdraw an application.');
    }
  } else if (role !== 'TPO' && role !== 'RECRUITER') {
    throw new ForbiddenError('Only TPO or assigned recruiters may review application statuses.');
  }

  if (!canTransitionApplication(from, to)) {
    throw new ConflictError(`Invalid application transition from ${from} to ${to}.`);
  }
}
