import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import { assertPermission } from '../auth/rbac.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { NotificationRepository } from '../repositories/notificationRepository.js';
import { UserRepository } from '../repositories/userRepository.js';
import { getEnv } from '../shared/env.js';
import { NotFoundError } from '../shared/errors.js';
import { decodeCursor, encodeCursor } from '../shared/pagination.js';
import { jsonSuccess } from '../shared/response.js';
import { paginationQuerySchema } from '../validation/authSchemas.js';
import { withHttpErrorBoundary } from './httpUtils.js';

export interface NotificationsHandlerDeps {
  userRepo: Pick<UserRepository, 'getUserById'>;
  notificationRepo: Pick<NotificationRepository, 'listByUser' | 'markRead'>;
  jwtVerifier: JwtVerifier;
}

export function createNotificationsHandler(deps: NotificationsHandlerDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const env = getEnv();
    return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
      const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);
      assertPermission(actor, 'notification:read');

      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const notificationId = event.pathParameters?.notificationId;

      if (method === 'GET' && path.endsWith('/notifications')) {
        const query = paginationQuerySchema.parse(event.queryStringParameters ?? {});
        const exclusiveStartKey = query.cursor
          ? decodeCursor(query.cursor, env.CURSOR_SIGNING_SALT)
          : undefined;
        const result = await deps.notificationRepo.listByUser(actor.userId, {
          limit: query.limit,
          exclusiveStartKey
        });
        return jsonSuccess(
          result.items,
          {
            requestId,
            ...(result.lastEvaluatedKey
              ? { nextCursor: encodeCursor(result.lastEvaluatedKey, env.CURSOR_SIGNING_SALT) }
              : {})
          },
          200,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      if (
        notificationId &&
        method === 'PATCH' &&
        path.endsWith(`/notifications/${notificationId}/read`)
      ) {
        const updated = await deps.notificationRepo.markRead(actor.userId, notificationId);
        return jsonSuccess(updated, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      throw new NotFoundError('Route not found.');
    });
  };
}

let defaultHandler: ReturnType<typeof createNotificationsHandler> | null = null;

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!defaultHandler) {
    const env = getEnv();
    const docClient = getDynamoDocClient(env.AWS_REGION);
    defaultHandler = createNotificationsHandler({
      userRepo: new UserRepository(docClient, env.DYNAMODB_TABLE_NAME),
      notificationRepo: new NotificationRepository(docClient, env.DYNAMODB_TABLE_NAME),
      jwtVerifier: createCognitoJwtVerifier({
        region: env.AWS_REGION,
        userPoolId: env.COGNITO_USER_POOL_ID,
        clientId: env.COGNITO_CLIENT_ID
      })
    });
  }
  return defaultHandler(event);
}
