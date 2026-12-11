import { z } from 'zod';
import { safeTextSchema } from './safeText.js';

const emailSchema = z.string().trim().email().max(254).transform((e) => e.toLowerCase());
const safeText = (max: number) => safeTextSchema(1, max);
const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must be at most 128 characters.')
  .regex(/[a-z]/, 'Password must include a lowercase letter.')
  .regex(/[A-Z]/, 'Password must include an uppercase letter.')
  .regex(/\d/, 'Password must include a number.');
const resetPasswordValueSchema = passwordSchema.regex(
  /[^A-Za-z0-9\s]/,
  'Password must include a special character.'
);

export const signupSchema = z
  .object({
    email: emailSchema,
    fullName: safeText(120),
    password: passwordSchema.optional(),
    department: safeText(80).optional(),
    graduationYear: z.number().int().min(2020).max(2035).optional(),
    cgpa: z.number().min(0).max(10).optional()
  })
  .strict();

export const confirmOtpSchema = z
  .object({
    email: emailSchema,
    otp: z.string().trim().regex(/^\d{6,8}$/, 'OTP must be 6 to 8 digits.')
  })
  .strict();

export const resendOtpSchema = z
  .object({
    email: emailSchema
  })
  .strict();

export const loginStartSchema = z
  .object({
    email: emailSchema
  })
  .strict();

export const loginVerifySchema = z
  .object({
    email: emailSchema,
    session: z.string().min(1).max(4096),
    otp: z.string().trim().regex(/^\d{6,8}$/, 'OTP must be 6 to 8 digits.')
  })
  .strict();

export const loginPasswordSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Password is required.').max(128)
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: emailSchema
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    email: emailSchema,
    resetToken: z.string().min(32).max(128),
    newPassword: resetPasswordValueSchema
  })
  .strict();

export const verifyResetOtpSchema = z
  .object({
    email: emailSchema,
    otp: z.string().trim().regex(/^\d{6,8}$/, 'OTP must be 6 to 8 digits.')
  })
  .strict();

export const setPasswordSchema = z
  .object({
    resetToken: z.string().min(32).max(128),
    newPassword: resetPasswordValueSchema
  })
  .strict();

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(1).max(4096)
  })
  .strict();

export const updateProfileSchema = z
  .object({
    fullName: safeText(120).optional(),
    department: safeText(80).optional(),
    graduationYear: z.number().int().min(2020).max(2035).optional(),
    cgpa: z.number().min(0).max(10).optional(),
    companyName: safeText(120).optional()
  })
  .strict();

export const provisionUserSchema = z
  .object({
    email: emailSchema,
    fullName: safeText(120),
    role: z.enum(['TPO', 'RECRUITER']),
    companyName: safeText(120).optional(),
    password: passwordSchema.optional()
  })
  .strict();

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(2048).optional()
});

export const listUsersQuerySchema = z.object({
  role: z.enum(['STUDENT', 'RECRUITER', 'TPO']).default('STUDENT'),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).max(2048).optional()
});

export const updateUserStatusSchema = z
  .object({
    status: z.enum(['ACTIVE', 'DISABLED'])
  })
  .strict();
