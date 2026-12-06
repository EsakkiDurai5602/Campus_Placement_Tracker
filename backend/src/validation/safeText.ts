import { z } from 'zod';

const UNSAFE_HTML_SCRIPT_RE =
  /<\s*\/?\s*(script|iframe|object|embed|svg)\b|javascript\s*:|\bon\w+\s*=/i;

/**
 * Validates trimmed string bounds and blocks common XSS script/handler patterns.
 */
export function safeTextSchema(min: number, max: number) {
  return z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((val) => !UNSAFE_HTML_SCRIPT_RE.test(val), {
      message: 'Unsafe HTML or script content is not allowed.'
    });
}
