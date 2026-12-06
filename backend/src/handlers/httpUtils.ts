import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { BadRequestError } from '../shared/errors.js';
import { createLogger } from '../shared/logger.js';
import { InMemoryRateLimiter } from '../shared/rateLimiter.js';
import { jsonError } from '../shared/response.js';

const globalIpLimiter = new InMemoryRateLimiter(120, 60_000);

export function getRequestId(event: APIGatewayProxyEventV2): string {
  return event.requestContext.requestId || 'unknown-request-id';
}

export function getOrigin(event: APIGatewayProxyEventV2): string | undefined {
  return event.headers.origin ?? event.headers.Origin;
}

export function parseJsonBody(event: APIGatewayProxyEventV2): unknown {
  if (!event.body) {
    throw new BadRequestError('Request body is required.');
  }
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;

  if (Buffer.byteLength(raw, 'utf8') > 64 * 1024) {
    throw new BadRequestError('Request body exceeds maximum allowed size.');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new BadRequestError('Malformed JSON request body.');
  }
}

export async function withHttpErrorBoundary(
  event: APIGatewayProxyEventV2,
  allowedOrigins: string[],
  fn: (requestId: string, origin: string | undefined) => Promise<APIGatewayProxyStructuredResultV2>
): Promise<APIGatewayProxyStructuredResultV2> {
  const requestId = getRequestId(event);
  const origin = getOrigin(event);
  const logger = createLogger(requestId);
  try {
    const sourceIp = event.requestContext.http.sourceIp || 'unknown';
    globalIpLimiter.consume(`global:${sourceIp}`);
    return await fn(requestId, origin);
  } catch (err) {
    logger.warn('http.request.failed', {
      path: event.rawPath,
      method: event.requestContext.http.method,
      errorName: err instanceof Error ? err.name : 'UnknownError'
    });
    return jsonError(err, requestId, origin, allowedOrigins);
  }
}
