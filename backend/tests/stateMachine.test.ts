import { describe, expect, it } from 'vitest';
import {
  assertApplicationTransition,
  assertDriveTransition,
  canTransitionApplication,
  canTransitionDrive
} from '../src/services/stateMachine.js';
import { ConflictError, ForbiddenError } from '../src/shared/errors.js';

describe('Drive & Application State Machines', () => {
  it('enforces valid drive transitions for TPO and rejects invalid/unauthorized transitions', () => {
    expect(canTransitionDrive('DRAFT', 'PUBLISHED')).toBe(true);
    expect(canTransitionDrive('PUBLISHED', 'PAUSED')).toBe(true);
    expect(canTransitionDrive('PUBLISHED', 'CLOSED')).toBe(true);
    expect(canTransitionDrive('CLOSED', 'PUBLISHED')).toBe(false);
    expect(canTransitionDrive('ARCHIVED', 'DRAFT')).toBe(false);

    expect(() => assertDriveTransition('DRAFT', 'PUBLISHED', 'TPO')).not.toThrow();
    expect(() => assertDriveTransition('DRAFT', 'PUBLISHED', 'STUDENT')).toThrow(ForbiddenError);
    expect(() => assertDriveTransition('DRAFT', 'PUBLISHED', 'RECRUITER')).toThrow(ForbiddenError);
    expect(() => assertDriveTransition('CLOSED', 'PUBLISHED', 'TPO')).toThrow(ConflictError);
  });

  it('enforces application state transitions and role constraints', () => {
    expect(canTransitionApplication('APPLIED', 'UNDER_REVIEW')).toBe(true);
    expect(canTransitionApplication('APPLIED', 'SHORTLISTED')).toBe(true);
    expect(canTransitionApplication('SHORTLISTED', 'INTERVIEW_SCHEDULED')).toBe(true);
    expect(canTransitionApplication('INTERVIEW_SCHEDULED', 'SELECTED')).toBe(true);
    expect(canTransitionApplication('SELECTED', 'OFFERED')).toBe(true);
    expect(canTransitionApplication('OFFERED', 'WITHDRAWN')).toBe(false);
    expect(canTransitionApplication('REJECTED', 'SHORTLISTED')).toBe(false);

    // Student can withdraw own application before SELECTED/OFFERED
    expect(() => assertApplicationTransition('SHORTLISTED', 'WITHDRAWN', 'STUDENT', true)).not.toThrow();
    expect(() => assertApplicationTransition('SELECTED', 'WITHDRAWN', 'STUDENT', true)).toThrow(ConflictError);
    expect(() => assertApplicationTransition('SHORTLISTED', 'WITHDRAWN', 'STUDENT', false)).toThrow(ForbiddenError);

    // Student cannot shortlist themselves
    expect(() => assertApplicationTransition('APPLIED', 'SHORTLISTED', 'STUDENT', true)).toThrow(ForbiddenError);

    // Recruiter/TPO can shortlist/reject/select, cannot withdraw for student
    expect(() => assertApplicationTransition('APPLIED', 'SHORTLISTED', 'RECRUITER', false)).not.toThrow();
    expect(() => assertApplicationTransition('APPLIED', 'WITHDRAWN', 'RECRUITER', false)).toThrow(ForbiddenError);
    expect(() => assertApplicationTransition('REJECTED', 'SELECTED', 'TPO', false)).toThrow(ConflictError);
  });
});
