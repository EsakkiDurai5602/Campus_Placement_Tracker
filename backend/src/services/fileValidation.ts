import { createHash } from 'node:crypto';
import path from 'node:path';
import { BadRequestError } from '../shared/errors.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export type AllowedMimeType = 'application/pdf' | 'image/jpeg' | 'image/png';

const ALLOWED_EXT_BY_MIME: Record<AllowedMimeType, readonly string[]> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png']
};

export function sanitizeFilename(rawName: string): string {
  const base = path.posix.basename(rawName.replace(/\\/g, '/'));
  const sanitized = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  if (!sanitized || sanitized.length > 120) {
    throw new BadRequestError('Invalid file name.');
  }
  return sanitized;
}

export function buildSafeS3Key(
  envName: string,
  userId: string,
  documentId: string,
  rawFilename: string
): string {
  const safeName = sanitizeFilename(rawFilename);
  return `${envName}/users/${userId}/${documentId}/${safeName}`;
}

export function assertAllowedUploadMetadata(
  contentType: string,
  filename: string,
  sizeBytes: number
): AllowedMimeType {
  if (sizeBytes <= 0 || sizeBytes > MAX_UPLOAD_BYTES) {
    throw new BadRequestError('File size must be between 1 byte and 5 MB.');
  }
  const normalizedMime = contentType.toLowerCase();
  if (
    normalizedMime !== 'application/pdf' &&
    normalizedMime !== 'image/jpeg' &&
    normalizedMime !== 'image/png'
  ) {
    throw new BadRequestError('Only PDF, JPG, JPEG, and PNG files are allowed.');
  }
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_EXT_BY_MIME[normalizedMime].includes(ext)) {
    throw new BadRequestError('File extension does not match declared content type.');
  }
  return normalizedMime;
}

/**
 * Verifies leading magic-byte signatures to prevent MIME/extension spoofing (e.g. HTML/SVG/EXE).
 */
export function validateFileMagicBytes(
  buffer: Buffer,
  declaredMime: string,
  filename: string
): AllowedMimeType {
  const mime = assertAllowedUploadMetadata(declaredMime, filename, buffer.byteLength);

  if (mime === 'application/pdf') {
    const isPdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    if (!isPdf) {
      throw new BadRequestError('File content does not match PDF signature.');
    }
    return mime;
  }

  if (mime === 'image/jpeg') {
    const isJpeg =
      buffer.byteLength >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (!isJpeg) {
      throw new BadRequestError('File content does not match JPEG signature.');
    }
    return mime;
  }

  const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const isPng =
    buffer.byteLength >= pngSig.length && pngSig.every((byte, idx) => buffer[idx] === byte);
  if (!isPng) {
    throw new BadRequestError('File content does not match PNG signature.');
  }
  return mime;
}

export function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}
