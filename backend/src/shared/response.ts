import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { ZodError } from 'zod';
import { AppError } from './errors.js';

const SECURITY_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store'
};

export function resolveCorsOrigin(
  requestOrigin: string | undefined,
  allowedOrigins: string[]
): string | null {
  if (!requestOrigin) {
    return null;
  }
  return allowedOrigins.includes(requestOrigin) ? requestOrigin : null;
}

function buildHeaders(
  requestOrigin: string | undefined,
  allowedOrigins: string[]
): Record<string, string> {
  const corsOrigin = resolveCorsOrigin(requestOrigin, allowedOrigins);
  if (!corsOrigin) {
    return { ...SECURITY_HEADERS };
  }
  return {
    ...SECURITY_HEADERS,
    'Access-Control-Allow-Origin': corsOrigin,
    Vary: 'Origin'
  };
}

export function jsonSuccess<T>(
  data: T,
  meta: { requestId: string; nextCursor?: string },
  statusCode = 200,
  requestOrigin?: string,
  allowedOrigins: string[] = []
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: buildHeaders(requestOrigin, allowedOrigins),
    body: JSON.stringify({
      success: true,
      data,
      meta
    })
  };
}

export function jsonError(
  err: unknown,
  requestId: string,
  requestOrigin?: string,
  allowedOrigins: string[] = []
): APIGatewayProxyStructuredResultV2 {
  const headers = buildHeaders(requestOrigin, allowedOrigins);

  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      headers,
      body: JSON.stringify({
        success: false,
        error: {
          code: err.code,
          message: err.message,
          requestId,
          ...(err.details !== undefined ? { details: err.details } : {})
        }
      })
    };
  }

  if (err instanceof ZodError) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          requestId,
          details: err.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message
          }))
        }
      })
    };
  }

  return {
    statusCode: 500,
    headers,
    body: JSON.stringify({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        requestId
      }
    })
  };
}
