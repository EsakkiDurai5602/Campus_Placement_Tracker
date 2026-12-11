import { z } from 'zod';
import { safeTextSchema } from './safeText.js';

const safeText = (min: number, max: number) => safeTextSchema(min, max);

export const createDriveSchema = z
  .object({
    companyName: safeText(2, 120),
    roleTitle: safeText(2, 120),
    description: safeText(4, 3000),
    eligibility: z
      .object({
        minCgpa: z.number().min(0).max(10),
        allowedDepartments: z.array(safeText(2, 40)).min(1).max(30),
        graduationYear: z.number().int().min(2020).max(2035).optional()
      })
      .strict(),
    packageRangeLpa: z
      .object({
        min: z.number().min(0).max(500),
        max: z.number().min(0).max(500)
      })
      .strict()
      .optional(),
    locations: z.array(safeText(2, 80)).min(1).max(20),
    requiredDocuments: z.array(safeText(2, 60)).max(10).default(['RESUME']),
    assignedRecruiterIds: z.array(safeText(1, 128)).max(20).default([]),
    openAt: z.string().datetime(),
    closeAt: z.string().datetime()
  })
  .strict();

export const updateDriveSchema = createDriveSchema.partial().strict();

export const listDrivesQuerySchema = z.object({
  status: z.enum(['DRAFT', 'PUBLISHED', 'PAUSED', 'CLOSED', 'ARCHIVED']).optional(),
  companyPrefix: z.string().trim().max(80).optional(),
  department: z.string().trim().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(2048).optional()
});

export const applyDriveSchema = z
  .object({
    resumeDocId: safeText(1, 128).optional(),
    coverNote: safeText(1, 1000).optional()
  })
  .strict();

export const updateApplicationStatusSchema = z
  .object({
    status: z.enum([
      'APPLIED',
      'UNDER_REVIEW',
      'SHORTLISTED',
      'INTERVIEW_SCHEDULED',
      'SELECTED',
      'OFFERED',
      'REJECTED',
      'WITHDRAWN'
    ]),
    reason: safeText(1, 500).optional()
  })
  .strict();

export const createRoundSchema = z
  .object({
    roundNumber: z.number().int().min(1).max(20),
    title: safeText(2, 120),
    scheduledAt: z.string().datetime(),
    mode: z.enum(['ONLINE', 'IN_PERSON']),
    meetingLinkOrVenue: safeText(2, 300).optional()
  })
  .strict();

export const updateRoundSchema = z
  .object({
    outcome: z.enum(['SCHEDULED', 'PASSED', 'FAILED', 'NO_SHOW']).optional(),
    feedback: safeText(1, 1500).optional(),
    scheduledAt: z.string().datetime().optional(),
    meetingLinkOrVenue: safeText(2, 300).optional()
  })
  .strict();

export const issueOfferSchema = z
  .object({
    packageLpa: z.number().min(0.5).max(500),
    joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'joiningDate must be YYYY-MM-DD.'),
    offerDocId: safeText(1, 128).optional(),
    notes: safeText(1, 1000).optional()
  })
  .strict();

export const createChatMessageSchema = z
  .object({
    body: safeText(1, 2000)
  })
  .strict();

export const dailyMetricsQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});
