import { ApiGatewayManagementApiClient } from '@aws-sdk/client-apigatewaymanagementapi';
import { SESClient } from '@aws-sdk/client-ses';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import { assertPermission, assertRecruiterDriveAccess } from '../auth/rbac.js';
import { ApplicationRepository } from '../repositories/applicationRepository.js';
import { ChatRepository } from '../repositories/chatRepository.js';
import { DashboardRepository } from '../repositories/dashboardRepository.js';
import { DocumentRepository } from '../repositories/documentRepository.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { DriveRepository } from '../repositories/driveRepository.js';
import { NotificationRepository } from '../repositories/notificationRepository.js';
import { UserRepository } from '../repositories/userRepository.js';
import { WsConnectionRepository } from '../repositories/wsConnectionRepository.js';
import { NotificationService } from '../services/notificationService.js';
import { RealtimeService } from '../services/realtimeService.js';
import { assertApplicationTransition } from '../services/stateMachine.js';
import { getEnv } from '../shared/env.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../shared/errors.js';
import { decodeCursor, encodeCursor } from '../shared/pagination.js';
import { jsonSuccess } from '../shared/response.js';
import { paginationQuerySchema } from '../validation/authSchemas.js';
import {
  applyDriveSchema,
  createChatMessageSchema,
  createRoundSchema,
  issueOfferSchema,
  updateApplicationStatusSchema,
  updateRoundSchema
} from '../validation/driveSchemas.js';
import type { ChatConversation } from '../types/domain.js';
import { parseJsonBody, withHttpErrorBoundary } from './httpUtils.js';

async function mapInBatches<T, R>(
  items: readonly T[],
  batchSize: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let index = 0; index < items.length; index += batchSize) {
    results.push(...(await Promise.all(items.slice(index, index + batchSize).map(mapper))));
  }
  return results;
}

export interface ApplicationsHandlerDeps {
  userRepo: Pick<UserRepository, 'getUserById'>;
  driveRepo: Pick<DriveRepository, 'getDriveById'> &
    Partial<Pick<DriveRepository, 'listDrivesByRecruiter'>>;
  docRepo?: Pick<DocumentRepository, 'linkRelatedEntity'>;
  chatRepo?: Pick<ChatRepository, 'sendMessage' | 'listMessages' | 'getLatestMessage'>;
  applicationRepo: Pick<
    ApplicationRepository,
    | 'createApplication'
    | 'getApplicationById'
    | 'listApplicationsByDrive'
    | 'listApplicationsByStudent'
    | 'updateApplicationStatus'
    | 'createRound'
    | 'listRounds'
    | 'updateRound'
    | 'issueOffer'
    | 'getOffer'
  >;
  notificationService: Pick<NotificationService, 'notifyUser'>;
  realtimeService: Pick<RealtimeService, 'publishToUsers'>;
  dashboardRepo: Pick<DashboardRepository, 'incrementApplicationCreated' | 'recordStatusTransition'>;
  jwtVerifier: JwtVerifier;
}

export function createApplicationsHandler(deps: ApplicationsHandlerDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const env = getEnv();
    return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
      const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const driveId = event.pathParameters?.driveId;
      const applicationId = event.pathParameters?.applicationId;
      const roundId = event.pathParameters?.roundId;

      if (method === 'GET' && path.endsWith('/users/me/applications')) {
        assertPermission(actor, 'application:read');
        const query = paginationQuerySchema.parse(event.queryStringParameters ?? {});
        const exclusiveStartKey = query.cursor
          ? decodeCursor(query.cursor, env.CURSOR_SIGNING_SALT)
          : undefined;
        const result = await deps.applicationRepo.listApplicationsByStudent(actor.userId, {
          limit: query.limit,
          exclusiveStartKey
        });
        const uniqueDriveIds = [...new Set(result.items.map((item) => item.driveId))];
        const drivePairs = await Promise.all(
          uniqueDriveIds.map(async (id) => {
            const drive = await deps.driveRepo.getDriveById(id).catch(() => null);
            return [id, drive] as const;
          })
        );
        const driveMap = new Map(drivePairs);
        const enriched = result.items.map((item) => {
          const drive = driveMap.get(item.driveId);
          return drive
            ? {
                ...item,
                companyName: drive.companyName,
                roleTitle: drive.roleTitle
              }
            : item;
        });
        return jsonSuccess(
          enriched,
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

      if (driveId && method === 'POST' && path.endsWith(`/drives/${driveId}/applications`)) {
        assertPermission(actor, 'application:apply');
        if (actor.role !== 'STUDENT') {
          throw new ForbiddenError('Only students can submit placement applications.');
        }
        const input = applyDriveSchema.parse(parseJsonBody(event));
        const [student, drive] = await Promise.all([
          deps.userRepo.getUserById(actor.userId),
          deps.driveRepo.getDriveById(driveId)
        ]);
        if (!student) {
          throw new NotFoundError('Student profile not found.');
        }
        if (!drive || drive.status !== 'PUBLISHED') {
          throw new ConflictError('This placement drive is not currently accepting applications.');
        }
        const nowMs = Date.now();
        if (nowMs < Date.parse(drive.openAt) || nowMs > Date.parse(drive.closeAt)) {
          throw new ConflictError('Drive application window is closed.');
        }
        if ((student.cgpa ?? 0) < drive.eligibility.minCgpa) {
          throw new BadRequestError(
            `Minimum CGPA of ${drive.eligibility.minCgpa} is required for this drive.`
          );
        }
        if (
          drive.eligibility.allowedDepartments.length > 0 &&
          (!student.department ||
            !drive.eligibility.allowedDepartments.includes(student.department))
        ) {
          throw new BadRequestError('Your department is not eligible for this placement drive.');
        }

        const app = await deps.applicationRepo.createApplication(
          {
            driveId,
            studentId: student.userId,
            studentEmail: student.email,
            studentName: student.fullName,
            studentDepartment: student.department,
            studentCgpa: student.cgpa,
            resumeDocId: input.resumeDocId,
            coverNote: input.coverNote
          },
          requestId
        );

        if (input.resumeDocId && deps.docRepo) {
          await deps.docRepo.linkRelatedEntity(input.resumeDocId, student.userId, app.applicationId);
        }

        await deps.dashboardRepo.incrementApplicationCreated(app.createdAt.slice(0, 10));
        await deps.notificationService.notifyUser({
          userId: student.userId,
          email: student.email,
          type: 'APPLICATION_SUBMITTED',
          title: `Application submitted for ${drive.companyName}`,
          message: `Your application for ${drive.roleTitle} at ${drive.companyName} has been recorded.`,
          entityType: 'APPLICATION',
          entityId: app.applicationId,
          sendEmail: true
        });
        await deps.realtimeService.publishToUsers(
          [student.userId, ...drive.assignedRecruiterIds],
          {
            type: 'APPLICATION_CREATED',
            driveId,
            applicationId: app.applicationId,
            status: app.status
          }
        );

        return jsonSuccess(app, { requestId }, 201, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (driveId && method === 'GET' && path.endsWith(`/drives/${driveId}/applications`)) {
        assertPermission(actor, 'application:review');
        const drive = await deps.driveRepo.getDriveById(driveId);
        if (!drive) {
          throw new NotFoundError('Placement drive not found.');
        }
        assertRecruiterDriveAccess(actor, drive.assignedRecruiterIds);
        const query = paginationQuerySchema.parse(event.queryStringParameters ?? {});
        const exclusiveStartKey = query.cursor
          ? decodeCursor(query.cursor, env.CURSOR_SIGNING_SALT)
          : undefined;
        const result = await deps.applicationRepo.listApplicationsByDrive(driveId, {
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

      if (applicationId && method === 'GET' && path.endsWith(`/applications/${applicationId}`)) {
        assertPermission(actor, 'application:read');
        const app = await deps.applicationRepo.getApplicationById(applicationId);
        if (!app) {
          throw new NotFoundError('Application not found.');
        }
        if (actor.role === 'STUDENT' && app.studentId !== actor.userId) {
          throw new ForbiddenError('You can only access your own applications.');
        }
        if (actor.role === 'RECRUITER') {
          const drive = await deps.driveRepo.getDriveById(app.driveId);
          assertRecruiterDriveAccess(actor, drive?.assignedRecruiterIds ?? []);
        }
        return jsonSuccess(app, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (
        applicationId &&
        method === 'PATCH' &&
        path.endsWith(`/applications/${applicationId}/status`)
      ) {
        const input = updateApplicationStatusSchema.parse(parseJsonBody(event));
        const app = await deps.applicationRepo.getApplicationById(applicationId);
        if (!app) {
          throw new NotFoundError('Application not found.');
        }
        const drive = await deps.driveRepo.getDriveById(app.driveId);
        const isOwningStudent = actor.role === 'STUDENT' && app.studentId === actor.userId;

        if (actor.role === 'RECRUITER') {
          assertPermission(actor, 'application:review');
          assertRecruiterDriveAccess(actor, drive?.assignedRecruiterIds ?? []);
        } else if (actor.role === 'TPO') {
          assertPermission(actor, 'application:review');
        }

        assertApplicationTransition(app.status, input.status, actor.role, isOwningStudent);

        const updated = await deps.applicationRepo.updateApplicationStatus(app, input.status, {
          actorUserId: actor.userId,
          actorRole: actor.role,
          requestId,
          reason: input.reason
        });

        await deps.dashboardRepo.recordStatusTransition(app.status, updated.status);
        await deps.notificationService.notifyUser({
          userId: app.studentId,
          email: app.studentEmail,
          type: 'APPLICATION_STATUS_CHANGED',
          title: `Application status updated: ${updated.status}`,
          message: `Your application status changed from ${app.status} to ${updated.status}.`,
          entityType: 'APPLICATION',
          entityId: app.applicationId,
          sendEmail: true
        });
        await deps.realtimeService.publishToUsers(
          [app.studentId, ...(drive?.assignedRecruiterIds ?? [])],
          {
            type: 'APPLICATION_STATUS_CHANGED',
            driveId: app.driveId,
            applicationId: app.applicationId,
            status: updated.status,
            updatedAt: updated.updatedAt
          }
        );

        return jsonSuccess(updated, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (
        applicationId &&
        method === 'GET' &&
        path.endsWith(`/applications/${applicationId}/rounds`)
      ) {
        assertPermission(actor, 'application:read');
        const app = await deps.applicationRepo.getApplicationById(applicationId);
        if (!app) {
          throw new NotFoundError('Application not found.');
        }
        if (actor.role === 'STUDENT' && app.studentId !== actor.userId) {
          throw new ForbiddenError();
        }
        if (actor.role === 'RECRUITER') {
          const drive = await deps.driveRepo.getDriveById(app.driveId);
          assertRecruiterDriveAccess(actor, drive?.assignedRecruiterIds ?? []);
        }
        const rounds = await deps.applicationRepo.listRounds(applicationId);
        return jsonSuccess(rounds, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (
        applicationId &&
        method === 'POST' &&
        path.endsWith(`/applications/${applicationId}/rounds`)
      ) {
        assertPermission(actor, 'interview:manage');
        const app = await deps.applicationRepo.getApplicationById(applicationId);
        if (!app) {
          throw new NotFoundError('Application not found.');
        }
        const drive = await deps.driveRepo.getDriveById(app.driveId);
        assertRecruiterDriveAccess(actor, drive?.assignedRecruiterIds ?? []);

        const input = createRoundSchema.parse(parseJsonBody(event));
        const round = await deps.applicationRepo.createRound({
          applicationId,
          driveId: app.driveId,
          roundNumber: input.roundNumber,
          title: input.title,
          scheduledAt: input.scheduledAt,
          mode: input.mode,
          meetingLinkOrVenue: input.meetingLinkOrVenue,
          createdBy: actor.userId
        });

        if (app.status === 'UNDER_REVIEW' || app.status === 'SHORTLISTED') {
          await deps.applicationRepo.updateApplicationStatus(app, 'INTERVIEW_SCHEDULED', {
            actorUserId: actor.userId,
            actorRole: actor.role,
            requestId
          });
          await deps.dashboardRepo.recordStatusTransition(app.status, 'INTERVIEW_SCHEDULED');
        }

        await deps.notificationService.notifyUser({
          userId: app.studentId,
          email: app.studentEmail,
          type: 'INTERVIEW_SCHEDULED',
          title: `Interview scheduled: ${round.title}`,
          message: `Round ${round.roundNumber} (${round.title}) is scheduled for ${round.scheduledAt}.`,
          entityType: 'APPLICATION',
          entityId: applicationId,
          sendEmail: true
        });
        await deps.realtimeService.publishToUsers([app.studentId], {
          type: 'INTERVIEW_SCHEDULED',
          applicationId,
          round
        });

        return jsonSuccess(round, { requestId }, 201, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (
        applicationId &&
        roundId &&
        method === 'PATCH' &&
        path.endsWith(`/applications/${applicationId}/rounds/${roundId}`)
      ) {
        assertPermission(actor, 'interview:manage');
        const app = await deps.applicationRepo.getApplicationById(applicationId);
        if (!app) {
          throw new NotFoundError('Application not found.');
        }
        const drive = await deps.driveRepo.getDriveById(app.driveId);
        assertRecruiterDriveAccess(actor, drive?.assignedRecruiterIds ?? []);

        const input = updateRoundSchema.parse(parseJsonBody(event));
        const round = await deps.applicationRepo.updateRound(applicationId, roundId, input);
        await deps.realtimeService.publishToUsers([app.studentId], {
          type: 'INTERVIEW_UPDATED',
          applicationId,
          round
        });
        return jsonSuccess(round, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (
        applicationId &&
        method === 'POST' &&
        path.endsWith(`/applications/${applicationId}/offer`)
      ) {
        assertPermission(actor, 'offer:issue');
        const app = await deps.applicationRepo.getApplicationById(applicationId);
        if (!app) {
          throw new NotFoundError('Application not found.');
        }
        const drive = await deps.driveRepo.getDriveById(app.driveId);
        assertRecruiterDriveAccess(actor, drive?.assignedRecruiterIds ?? []);

        assertApplicationTransition(app.status, 'OFFERED', actor.role, false);
        const input = issueOfferSchema.parse(parseJsonBody(event));
        const offer = await deps.applicationRepo.issueOffer({
          applicationId,
          driveId: app.driveId,
          studentId: app.studentId,
          packageLpa: input.packageLpa,
          joiningDate: input.joiningDate,
          offerDocId: input.offerDocId,
          notes: input.notes,
          issuedBy: actor.userId
        });

        await deps.applicationRepo.updateApplicationStatus(app, 'OFFERED', {
          actorUserId: actor.userId,
          actorRole: actor.role,
          requestId
        });
        await deps.dashboardRepo.recordStatusTransition(app.status, 'OFFERED');
        await deps.notificationService.notifyUser({
          userId: app.studentId,
          email: app.studentEmail,
          type: 'OFFER_ISSUED',
          title: `Offer issued (${input.packageLpa} LPA)`,
          message: `An offer has been issued for your application. Joining date: ${input.joiningDate}.`,
          entityType: 'APPLICATION',
          entityId: applicationId,
          sendEmail: true
        });
        await deps.realtimeService.publishToUsers([app.studentId], {
          type: 'OFFER_ISSUED',
          applicationId,
          status: 'OFFERED',
          offer
        });

        return jsonSuccess(offer, { requestId }, 201, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (
        applicationId &&
        method === 'GET' &&
        path.endsWith(`/applications/${applicationId}/offer`)
      ) {
        assertPermission(actor, 'application:read');
        const app = await deps.applicationRepo.getApplicationById(applicationId);
        if (!app) {
          throw new NotFoundError('Application not found.');
        }
        if (actor.role === 'STUDENT' && app.studentId !== actor.userId) {
          throw new ForbiddenError();
        }
        if (actor.role === 'RECRUITER') {
          const drive = await deps.driveRepo.getDriveById(app.driveId);
          assertRecruiterDriveAccess(actor, drive?.assignedRecruiterIds ?? []);
        }
        const offer = await deps.applicationRepo.getOffer(applicationId);
        if (!offer) {
          throw new NotFoundError('Offer record not found.');
        }
        return jsonSuccess(offer, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'GET' && path.endsWith('/chat/conversations')) {
        assertPermission(actor, 'application:read');
        if (actor.role !== 'STUDENT' && actor.role !== 'RECRUITER') {
          throw new ForbiddenError('Chat is only available between students and recruiters.');
        }
        const chatRepo = deps.chatRepo;
        if (!chatRepo) {
          throw new NotFoundError('Chat service is unavailable.');
        }

        const conversations: ChatConversation[] = [];
        if (actor.role === 'STUDENT') {
          const apps = await deps.applicationRepo.listApplicationsByStudent(actor.userId, { limit: 50 });
          const uniqueDriveIds = [...new Set(apps.items.map((a) => a.driveId))];
          const drives = await mapInBatches(
            uniqueDriveIds,
            10,
            async (id) => [id, await deps.driveRepo.getDriveById(id)] as const
          );
          const driveMap = new Map(drives);
          const latestMessages = await mapInBatches(
            apps.items,
            10,
            (app) => chatRepo.getLatestMessage(app.applicationId)
          );
          apps.items.forEach((app, index) => {
            const drive = driveMap.get(app.driveId);
            if (!drive) return;
            const lastMessage = latestMessages[index];
            conversations.push({
              applicationId: app.applicationId,
              driveId: app.driveId,
              companyName: drive.companyName,
              roleTitle: drive.roleTitle,
              studentId: app.studentId,
              studentName: app.studentName,
              studentEmail: app.studentEmail,
              applicationStatus: app.status,
              assignedRecruiterIds: drive.assignedRecruiterIds,
              ...(lastMessage ? { lastMessage } : {}),
              updatedAt: lastMessage?.createdAt ?? app.updatedAt
            });
          });
        } else {
          const drivesRes = deps.driveRepo.listDrivesByRecruiter
            ? await deps.driveRepo.listDrivesByRecruiter(actor.userId, { limit: 50 })
            : { items: [] };
          const applicationsByDrive = await mapInBatches(
            drivesRes.items,
            10,
            async (drive) => ({
              drive,
              applications: await deps.applicationRepo.listApplicationsByDrive(drive.driveId, {
                limit: 50
              })
            })
          );
          const applicationEntries = applicationsByDrive.flatMap(({ drive, applications }) =>
            applications.items.map((app) => ({ app, drive }))
          );
          const latestMessages = await mapInBatches(
            applicationEntries,
            10,
            ({ app }) => chatRepo.getLatestMessage(app.applicationId)
          );
          applicationEntries.forEach(({ app, drive }, index) => {
            const lastMessage = latestMessages[index];
            conversations.push({
              applicationId: app.applicationId,
              driveId: app.driveId,
              companyName: drive.companyName,
              roleTitle: drive.roleTitle,
              studentId: app.studentId,
              studentName: app.studentName,
              studentEmail: app.studentEmail,
              applicationStatus: app.status,
              assignedRecruiterIds: drive.assignedRecruiterIds,
              ...(lastMessage ? { lastMessage } : {}),
              updatedAt: lastMessage?.createdAt ?? app.updatedAt
            });
          });
        }

        conversations.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return jsonSuccess(conversations, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (
        applicationId &&
        method === 'GET' &&
        path.endsWith(`/applications/${applicationId}/messages`)
      ) {
        assertPermission(actor, 'application:read');
        const app = await deps.applicationRepo.getApplicationById(applicationId);
        if (!app) {
          throw new NotFoundError('Application not found.');
        }
        const drive = await deps.driveRepo.getDriveById(app.driveId);
        if (!drive) {
          throw new NotFoundError('Placement drive not found.');
        }
        const chatRepo = deps.chatRepo;
        if (!chatRepo) {
          throw new NotFoundError('Chat service is unavailable.');
        }
        const isOwningStudent = actor.role === 'STUDENT' && app.studentId === actor.userId;
        const isAssignedRecruiter =
          actor.role === 'RECRUITER' && drive.assignedRecruiterIds.includes(actor.userId);
        if (!isOwningStudent && !isAssignedRecruiter) {
          throw new ForbiddenError(
            'Chat is restricted to the applicant student and assigned recruiters for this drive.'
          );
        }
        const messages = await chatRepo.listMessages(applicationId);
        return jsonSuccess(messages, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (
        applicationId &&
        method === 'POST' &&
        path.endsWith(`/applications/${applicationId}/messages`)
      ) {
        assertPermission(actor, 'application:read');
        if (actor.role !== 'STUDENT' && actor.role !== 'RECRUITER') {
          throw new ForbiddenError('Only students and recruiters can exchange application messages.');
        }
        const app = await deps.applicationRepo.getApplicationById(applicationId);
        if (!app) {
          throw new NotFoundError('Application not found.');
        }
        const drive = await deps.driveRepo.getDriveById(app.driveId);
        if (!drive) {
          throw new NotFoundError('Placement drive not found.');
        }
        const isOwningStudent = actor.role === 'STUDENT' && app.studentId === actor.userId;
        const isAssignedRecruiter =
          actor.role === 'RECRUITER' && drive.assignedRecruiterIds.includes(actor.userId);
        if (!isOwningStudent && !isAssignedRecruiter) {
          throw new ForbiddenError(
            'Chat is restricted to the applicant student and assigned recruiters for this drive.'
          );
        }
        const chatRepo = deps.chatRepo;
        if (!chatRepo) {
          throw new NotFoundError('Chat service is unavailable.');
        }

        const input = createChatMessageSchema.parse(parseJsonBody(event));
        const senderProfile = await deps.userRepo.getUserById(actor.userId);
        const senderName = senderProfile?.fullName ?? (actor.role === 'STUDENT' ? app.studentName : 'Recruiter');

        const message = await chatRepo.sendMessage({
          applicationId,
          driveId: app.driveId,
          senderUserId: actor.userId,
          senderName,
          senderRole: actor.role,
          body: input.body
        });

        const recipientIds =
          actor.role === 'STUDENT' ? drive.assignedRecruiterIds : [app.studentId];

        await deps.realtimeService.publishToUsers([actor.userId, ...recipientIds], {
          type: 'CHAT_MESSAGE',
          applicationId,
          driveId: app.driveId,
          message
        });

        await Promise.all(
          recipientIds.map(async (recipientId) => {
            const recipientProfile =
              recipientId === app.studentId
                ? { email: app.studentEmail }
                : await deps.userRepo.getUserById(recipientId);
            if (!recipientProfile?.email) return;
            await deps.notificationService.notifyUser({
              userId: recipientId,
              email: recipientProfile.email,
              type: 'CHAT_MESSAGE',
              title: `New message from ${senderName} (${drive.companyName})`,
              message: input.body.slice(0, 140),
              entityType: 'APPLICATION',
              entityId: applicationId,
              sendEmail: false
            });
          })
        );

        return jsonSuccess(message, { requestId }, 201, origin, env.ALLOWED_WEB_ORIGINS);
      }

      throw new NotFoundError('Route not found.');
    });
  };
}

let defaultHandler: ReturnType<typeof createApplicationsHandler> | null = null;

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!defaultHandler) {
    const env = getEnv();
    const docClient = getDynamoDocClient(env.AWS_REGION);
    const sesClient = new SESClient({ region: env.AWS_REGION });
    const apiGwClient = env.WS_API_ENDPOINT
      ? new ApiGatewayManagementApiClient({ endpoint: env.WS_API_ENDPOINT })
      : null;

    defaultHandler = createApplicationsHandler({
      userRepo: new UserRepository(docClient, env.DYNAMODB_TABLE_NAME),
      driveRepo: new DriveRepository(docClient, env.DYNAMODB_TABLE_NAME),
      docRepo: new DocumentRepository(docClient, env.DYNAMODB_TABLE_NAME),
      chatRepo: new ChatRepository(docClient, env.DYNAMODB_TABLE_NAME),
      applicationRepo: new ApplicationRepository(docClient, env.DYNAMODB_TABLE_NAME),
      notificationService: new NotificationService(
        new NotificationRepository(docClient, env.DYNAMODB_TABLE_NAME),
        sesClient,
        env.SES_SENDER_EMAIL
      ),
      realtimeService: new RealtimeService(
        new WsConnectionRepository(docClient, env.DYNAMODB_TABLE_NAME),
        apiGwClient
      ),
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
