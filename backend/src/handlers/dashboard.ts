import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import { assertPermission } from '../auth/rbac.js';
import { DashboardRepository } from '../repositories/dashboardRepository.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { UserRepository } from '../repositories/userRepository.js';
import { getEnv } from '../shared/env.js';
import { NotFoundError } from '../shared/errors.js';
import { jsonSuccess } from '../shared/response.js';
import { dailyMetricsQuerySchema } from '../validation/driveSchemas.js';
import { withHttpErrorBoundary } from './httpUtils.js';

export interface DashboardHandlerDeps {
  userRepo: Pick<UserRepository, 'getUserById'>;
  dashboardRepo: Pick<DashboardRepository, 'getSummary' | 'getDailyMetrics'>;
  jwtVerifier: JwtVerifier;
}

export function createDashboardHandler(deps: DashboardHandlerDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const env = getEnv();
    return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
      const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);
      assertPermission(actor, 'dashboard:read');

      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;

      if (method === 'GET' && path.endsWith('/dashboard/summary')) {
        const summary = await deps.dashboardRepo.getSummary();
        return jsonSuccess(summary, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'GET' && path.endsWith('/dashboard/daily')) {
        const query = dailyMetricsQuerySchema.parse(event.queryStringParameters ?? {});
        const to = query.to ?? new Date().toISOString().slice(0, 10);
        const fromDate = new Date(Date.parse(to) - 29 * 86400 * 1000).toISOString().slice(0, 10);
        const metrics = await deps.dashboardRepo.getDailyMetrics(query.from ?? fromDate, to);
        return jsonSuccess(metrics, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      throw new NotFoundError('Route not found.');
    });
  };
}

let defaultHandler: ReturnType<typeof createDashboardHandler> | null = null;

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!defaultHandler) {
    const env = getEnv();
    const docClient = getDynamoDocClient(env.AWS_REGION);
    defaultHandler = createDashboardHandler({
      userRepo: new UserRepository(docClient, env.DYNAMODB_TABLE_NAME),
      dashboardRepo: new DashboardRepository(docClient, env.DYNAMODB_TABLE_NAME),
      jwtVerifier: createCognitoJwtVerifier({
        region: env.AWS_REGION,
        userPoolId: env.COGNITO_USER_POOL_ID,
        clientId: env.COGNITO_CLIENT_ID
      })
    });
  }
  return defaultHandler(event);
}
