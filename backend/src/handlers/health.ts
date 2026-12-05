import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { getEnv } from '../shared/env.js';
import { jsonSuccess } from '../shared/response.js';
import { withHttpErrorBoundary } from './httpUtils.js';

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  const env = getEnv();
  return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
    return jsonSuccess(
      {
        status: 'ok',
        service: 'placetrack-api',
        env: env.APP_ENV,
        timestamp: new Date().toISOString()
      },
      { requestId },
      200,
      origin,
      env.ALLOWED_WEB_ORIGINS
    );
  });
}
