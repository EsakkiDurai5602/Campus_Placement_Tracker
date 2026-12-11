import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_SIZE_BYTES,
  otpFormSchema,
  signupFormSchema,
  validateUploadFileClient
} from '@/lib/validation/forms';

describe('Web Form & Upload Validation', () => {
  it('validates student signup and OTP schemas', () => {
    expect(
      signupFormSchema.parse({
        email: 's1@campus.edu',
        fullName: 'Alice Student',
        password: 'Password123',
        department: 'CSE',
        graduationYear: '2027',
        cgpa: '8.5'
      }).cgpa
    ).toBe(8.5);

    expect(() => otpFormSchema.parse({ otp: 'abc' })).toThrow();
    expect(otpFormSchema.parse({ otp: '123456' }).otp).toBe('123456');
  });

  it('allows PDF/JPG/PNG <= 5 MB and rejects SVG or oversized files', () => {
    const validPdf = new File(['%PDF-1.7'], 'resume.pdf', { type: 'application/pdf' });
    expect(validateUploadFileClient(validPdf)).toBeNull();

    const svgFile = new File(['<svg/>'], 'evil.svg', { type: 'image/svg+xml' });
    expect(validateUploadFileClient(svgFile)).toMatch(/Only PDF, JPG, JPEG, and PNG/);

    const bigFile = new File([new Uint8Array(MAX_FILE_SIZE_BYTES + 1)], 'huge.pdf', {
      type: 'application/pdf'
    });
    expect(validateUploadFileClient(bigFile)).toMatch(/5 MB/);
  });
});
