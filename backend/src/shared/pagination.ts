import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestError } from './errors.js';

export type DynamoKey = Record<string, unknown>;

function signPayload(encoded: string, secret: string): string {
  return createHmac('sha256', secret).update(encoded).digest('base64url');
}

/**
 * Encodes a DynamoDB LastEvaluatedKey into an opaque HMAC-signed cursor.
 */
export function encodeCursor(key: DynamoKey, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');
  const sig = signPayload(encoded, secret);
  return `${encoded}.${sig}`;
}

/**
 * Verifies and decodes an opaque pagination cursor back into a DynamoDB ExclusiveStartKey.
 */
export function decodeCursor(cursor: string, secret: string): DynamoKey {
  const parts = cursor.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new BadRequestError('Invalid pagination cursor.');
  }
  const [encoded, providedSig] = parts;
  const expectedSig = signPayload(encoded, secret);

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new BadRequestError('Invalid pagination cursor.');
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new BadRequestError('Invalid pagination cursor.');
    }
    return parsed as DynamoKey;
  } catch {
    throw new BadRequestError('Invalid pagination cursor.');
  }
}
