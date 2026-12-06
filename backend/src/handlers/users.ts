import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import { AuditRepository } from '../repositories/auditRepository.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { UserRepository } from '../repositories/userRepository.js';
import { CognitoAuthService } from '../services/cognitoAuthService.js';
import { UserService } from '../services/userService.js';
import { getEnv } from '../shared/env.js';
import { NotFoundError } from '../shared/errors.js';
import { jsonSuccess } from '../shared/response.js';
import {
  listUsersQuerySchema,
  paginationQuerySchema,
  provisionUserSchema,
  updateProfileSchema,
  updateUserStatusSchema
} from '../validation/authSchemas.js';
import { parseJsonBody, withHttpErrorBoundary } from './httpUtils.js';

export interface UsersHandlerDeps {
  cognitoAuthService: CognitoAuthService;
  userRepo: Pick<
    UserRepository,
    'getUserById' | 'createUser' | 'updateProfile' | 'listUsersByRole' | 'updateUserStatus'
  >;
  auditRepo: Pick<AuditRepository, 'recordEvent' | 'listAuditEvents'>;
  jwtVerifier: JwtVerifier;
}

export function createUsersHandler(deps: UsersHandlerDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const env = getEnv();
    return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
      const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);
      const userService = new UserService(
        deps.userRepo,
        deps.auditRepo,
        deps.cognitoAuthService,
        env.CURSOR_SIGNING_SALT
      );

      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;

      if (method === 'GET' && path.endsWith('/users/me')) {
        const profile = await userService.getMe(actor);
        return jsonSuccess(profile, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'PATCH' && path.endsWith('/users/me')) {
        const input = updateProfileSchema.parse(parseJsonBody(event));
        const updated = await userService.updateMe(actor, input, requestId);
        return jsonSuccess(updated, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/users/provision')) {
        const input = provisionUserSchema.parse(parseJsonBody(event));
        const created = await userService.provisionUser(actor, input, requestId);
        return jsonSuccess(created, { requestId }, 201, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'GET' && path.endsWith('/users')) {
        const query = listUsersQuerySchema.parse(event.queryStringParameters ?? {});
        const result = await userService.listUsers(actor, query);
        return jsonSuccess(
          result.items,
          { requestId, ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}) },
          200,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      if (method === 'PATCH' && path.endsWith('/status')) {
        const match = /\/users\/([^/]+)\/status$/.exec(path);
        const targetUserId = event.pathParameters?.userId ?? match?.[1];
        if (!targetUserId) {
          throw new NotFoundError('User ID is required.');
        }
        const input = updateUserStatusSchema.parse(parseJsonBody(event));
        const updated = await userService.updateUserStatus(
          actor,
          targetUserId,
          input.status,
          requestId
        );
        return jsonSuccess(updated, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'GET' && path.endsWith('/audit')) {
        const query = paginationQuerySchema.parse(event.queryStringParameters ?? {});
        const result = await userService.listAuditLogs(actor, query);
        return jsonSuccess(
          result.items,
          { requestId, ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}) },
          200,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      throw new NotFoundError('Route not found.');
    });
  };
}

let defaultHandler: ReturnType<typeof createUsersHandler> | null = null;

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!defaultHandler) {
    const env = getEnv();
    const docClient = getDynamoDocClient(env.AWS_REGION);
    defaultHandler = createUsersHandler({
      cognitoAuthService: new CognitoAuthService(
        env.AWS_REGION,
        env.COGNITO_USER_POOL_ID,
        env.COGNITO_CLIENT_ID
      ),
      userRepo: new UserRepository(docClient, env.DYNAMODB_TABLE_NAME),
      auditRepo: new AuditRepository(docClient, env.DYNAMODB_TABLE_NAME),
      jwtVerifier: createCognitoJwtVerifier({
        region: env.AWS_REGION,
        userPoolId: env.COGNITO_USER_POOL_ID,
        clientId: env.COGNITO_CLIENT_ID
      })
    });
  }
  return defaultHandler(event);
}
