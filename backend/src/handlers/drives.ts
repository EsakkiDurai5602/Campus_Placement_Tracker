import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import { assertPermission, assertRecruiterDriveAccess } from '../auth/rbac.js';
import { DashboardRepository } from '../repositories/dashboardRepository.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { DriveRepository } from '../repositories/driveRepository.js';
import { UserRepository } from '../repositories/userRepository.js';
import { assertDriveTransition } from '../services/stateMachine.js';
import { getEnv } from '../shared/env.js';
import { NotFoundError } from '../shared/errors.js';
import { decodeCursor, encodeCursor } from '../shared/pagination.js';
import { jsonSuccess } from '../shared/response.js';
import {
  createDriveSchema,
  listDrivesQuerySchema,
  updateDriveSchema
} from '../validation/driveSchemas.js';
import { parseJsonBody, withHttpErrorBoundary } from './httpUtils.js';

export interface DrivesHandlerDeps {
  userRepo: Pick<UserRepository, 'getUserById'>;
  driveRepo: Pick<
    DriveRepository,
    | 'createDrive'
    | 'getDriveById'
    | 'updateDrive'
    | 'transitionDriveStatus'
    | 'listDrivesByStatus'
    | 'listDrivesByRecruiter'
  >;
  dashboardRepo: Pick<DashboardRepository, 'incrementDriveCounters' | 'incrementPublishedDrives'>;
  jwtVerifier: JwtVerifier;
}

export function createDrivesHandler(deps: DrivesHandlerDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const env = getEnv();
    return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
      const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const driveId = event.pathParameters?.driveId;

      if (method === 'GET' && path.endsWith('/drives')) {
        assertPermission(actor, 'drive:read');
        const query = listDrivesQuerySchema.parse(event.queryStringParameters ?? {});
        const exclusiveStartKey = query.cursor
          ? decodeCursor(query.cursor, env.CURSOR_SIGNING_SALT)
          : undefined;

        if (actor.role === 'RECRUITER') {
          const result = await deps.driveRepo.listDrivesByRecruiter(actor.userId, {
            limit: query.limit,
            ...(exclusiveStartKey ? { exclusiveStartKey } : {})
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

        const effectiveStatus = actor.role === 'STUDENT' ? 'PUBLISHED' : (query.status ?? 'PUBLISHED');
        const result = await deps.driveRepo.listDrivesByStatus({
          status: effectiveStatus,
          companyPrefix: query.companyPrefix,
          department: query.department,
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

      if (method === 'POST' && path.endsWith('/drives')) {
        assertPermission(actor, 'drive:create');
        const input = createDriveSchema.parse(parseJsonBody(event));
        const drive = await deps.driveRepo.createDrive(
          {
            ...input,
            createdBy: actor.userId
          },
          { actorUserId: actor.userId, actorRole: actor.role, requestId }
        );
        await deps.dashboardRepo.incrementDriveCounters(drive.createdAt.slice(0, 10), 0);
        return jsonSuccess(drive, { requestId }, 201, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (driveId && method === 'GET' && path.endsWith(`/drives/${driveId}`)) {
        assertPermission(actor, 'drive:read');
        const drive = await deps.driveRepo.getDriveById(driveId);
        if (!drive) {
          throw new NotFoundError('Placement drive not found.');
        }
        if (actor.role === 'STUDENT' && drive.status !== 'PUBLISHED') {
          throw new NotFoundError('Placement drive not found.');
        }
        if (actor.role === 'RECRUITER') {
          assertRecruiterDriveAccess(actor, drive.assignedRecruiterIds);
        }
        return jsonSuccess(drive, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (driveId && method === 'PATCH' && path.endsWith(`/drives/${driveId}`)) {
        assertPermission(actor, 'drive:update');
        const input = updateDriveSchema.parse(parseJsonBody(event));
        const updated = await deps.driveRepo.updateDrive(driveId, input);
        return jsonSuccess(updated, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (driveId && method === 'POST' && path.endsWith(`/drives/${driveId}/publish`)) {
        assertPermission(actor, 'drive:publish');
        const drive = await deps.driveRepo.getDriveById(driveId);
        if (!drive) {
          throw new NotFoundError('Placement drive not found.');
        }
        assertDriveTransition(drive.status, 'PUBLISHED', actor.role);
        const published = await deps.driveRepo.transitionDriveStatus(drive, 'PUBLISHED', {
          actorUserId: actor.userId,
          actorRole: actor.role,
          requestId
        });
        await deps.dashboardRepo.incrementPublishedDrives(1);
        return jsonSuccess(published, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (driveId && method === 'POST' && path.endsWith(`/drives/${driveId}/close`)) {
        assertPermission(actor, 'drive:close');
        const drive = await deps.driveRepo.getDriveById(driveId);
        if (!drive) {
          throw new NotFoundError('Placement drive not found.');
        }
        assertDriveTransition(drive.status, 'CLOSED', actor.role);
        const closed = await deps.driveRepo.transitionDriveStatus(drive, 'CLOSED', {
          actorUserId: actor.userId,
          actorRole: actor.role,
          requestId
        });
        if (drive.status === 'PUBLISHED') {
          await deps.dashboardRepo.incrementPublishedDrives(-1);
        }
        return jsonSuccess(closed, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (driveId && method === 'DELETE' && path.endsWith(`/drives/${driveId}`)) {
        assertPermission(actor, 'drive:delete');
        const drive = await deps.driveRepo.getDriveById(driveId);
        if (!drive) {
          throw new NotFoundError('Placement drive not found.');
        }
        assertDriveTransition(drive.status, 'ARCHIVED', actor.role);
        const archived = await deps.driveRepo.transitionDriveStatus(drive, 'ARCHIVED', {
          actorUserId: actor.userId,
          actorRole: actor.role,
          requestId
        });
        if (drive.status === 'PUBLISHED') {
          await deps.dashboardRepo.incrementPublishedDrives(-1);
        }
        return jsonSuccess(archived, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      throw new NotFoundError('Route not found.');
    });
  };
}

let defaultHandler: ReturnType<typeof createDrivesHandler> | null = null;

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!defaultHandler) {
    const env = getEnv();
    const docClient = getDynamoDocClient(env.AWS_REGION);
    defaultHandler = createDrivesHandler({
      userRepo: new UserRepository(docClient, env.DYNAMODB_TABLE_NAME),
      driveRepo: new DriveRepository(docClient, env.DYNAMODB_TABLE_NAME),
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
