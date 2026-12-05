import { z } from 'zod';
import { MAX_UPLOAD_BYTES } from '../services/fileValidation.js';

export const uploadUrlSchema = z
  .object({
    filename: z.string().trim().min(1).max(120),
    contentType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
    sizeBytes: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
    purpose: z.enum(['RESUME', 'OFFER_LETTER', 'CERTIFICATE']),
    relatedEntityId: z.string().trim().min(1).max(128).optional()
  })
  .strict();

export const completeUploadSchema = z
  .object({
    sha256: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 hex digest.').optional()
  })
  .strict();

export const createPaymentOrderSchema = z
  .object({
    amountPaise: z.number().int().min(100).max(500000),
    currency: z.literal('INR').default('INR'),
    purpose: z.string().trim().min(2).max(120)
  })
  .strict();

export const verifyPaymentSchema = z
  .object({
    orderId: z.string().trim().min(3).max(128),
    paymentId: z.string().trim().min(3).max(128),
    signature: z.string().trim().min(10).max(256),
    amountPaise: z.number().int().min(100).max(500000),
    currency: z.literal('INR').default('INR')
  })
  .strict();

export const refundPaymentSchema = z
  .object({
    orderId: z.string().trim().min(3).max(128),
    reason: z.string().trim().min(2).max(300).optional()
  })
  .strict();
