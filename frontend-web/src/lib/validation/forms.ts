import { z } from 'zod';

export const passwordValueSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128)
  .regex(/[a-z]/, 'Include at least one lowercase letter.')
  .regex(/[A-Z]/, 'Include at least one uppercase letter.')
  .regex(/\d/, 'Include at least one number.');

export const resetPasswordValueSchema = passwordValueSchema.regex(
  /[^A-Za-z0-9\s]/,
  'Include at least one special character.'
);

export const passwordResetFormSchema = z
  .object({
    newPassword: resetPasswordValueSchema,
    confirmPassword: z.string()
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  });

export const signupFormSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  fullName: z.string().trim().min(2, 'Full name is required.').max(120),
  password: passwordValueSchema,
  department: z.string().trim().min(2, 'Department is required.').max(40),
  graduationYear: z.coerce.number().int().min(2020).max(2035),
  cgpa: z.coerce.number().min(0).max(10)
});

export const otpFormSchema = z.object({
  otp: z.string().trim().regex(/^\d{6,8}$/, 'Enter the 6 to 8 digit email OTP.')
});

export const loginEmailSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.')
});

export const loginPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.').max(128)
});

export const createDriveFormSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  roleTitle: z.string().trim().min(2).max(120),
  description: z.string().trim().min(4).max(3000),
  minCgpa: z.coerce.number().min(0).max(10),
  departmentsCsv: z.string().trim().min(2),
  locationsCsv: z.string().trim().min(2),
  minLpa: z.coerce.number().min(0).max(500).optional(),
  maxLpa: z.coerce.number().min(0).max(500).optional(),
  assignedRecruitersCsv: z.string().optional(),
  openAt: z.string().min(1),
  closeAt: z.string().min(1)
});

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export function validateUploadFileClient(file: File): string | null {
  if (file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES) {
    return 'File size must be between 1 byte and 5 MB.';
  }
  if (!ALLOWED_MIME_TYPES.includes(file.type as (typeof ALLOWED_MIME_TYPES)[number])) {
    return 'Only PDF, JPG, JPEG, and PNG files are allowed.';
  }
  return null;
}
