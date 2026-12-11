import { randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import type { AuditRepository } from '../repositories/auditRepository.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { UserRepository } from '../repositories/userRepository.js';
import { AuditRepository as AuditRepoImpl } from '../repositories/auditRepository.js';
import { CognitoAuthService } from '../services/cognitoAuthService.js';
import { PasswordResetService } from '../services/passwordResetService.js';
import { PasswordResetRepository } from '../repositories/passwordResetRepository.js';
import { SESClient } from '@aws-sdk/client-ses';
import { getEnv } from '../shared/env.js';
import { AppError, NotFoundError } from '../shared/errors.js';
import { InMemoryRateLimiter } from '../shared/rateLimiter.js';
import { jsonSuccess } from '../shared/response.js';

const authIpLimiter = new InMemoryRateLimiter(20, 60_000);
import {
  confirmOtpSchema,
  forgotPasswordSchema,
  loginPasswordSchema,
  loginStartSchema,
  loginVerifySchema,
  refreshSchema,
  resendOtpSchema,
  resetPasswordSchema,
  setPasswordSchema,
  signupSchema,
  verifyResetOtpSchema
} from '../validation/authSchemas.js';
import { parseJsonBody, withHttpErrorBoundary } from './httpUtils.js';

export interface AuthHandlerDeps {
  cognitoAuthService: CognitoAuthService;
  userRepo: Pick<UserRepository, 'createUser' | 'getUserById' | 'getUserByEmail'>;
  auditRepo: Pick<AuditRepository, 'recordEvent'>;
  jwtVerifier: JwtVerifier;
  passwordResetService?: Pick<
    PasswordResetService,
    'requestCode' | 'verifyCode' | 'resetPassword'
  >;
}

export function createAuthHandler(deps: AuthHandlerDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const env = getEnv();
    return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const sourceIp = event.requestContext.http.sourceIp || 'unknown';

      if (method === 'POST') {
        authIpLimiter.consume(`auth:${sourceIp}:${path}`);
      }

      if (method === 'POST' && path.endsWith('/auth/signup')) {
        const input = signupSchema.parse(parseJsonBody(event));
        const { userSub, userConfirmed } = await deps.cognitoAuthService.signup(
          input.email,
          input.fullName,
          input.password
        );
        const profile = await deps.userRepo.createUser(
          {
            userId: userSub,
            email: input.email,
            fullName: input.fullName,
            role: 'STUDENT',
            department: input.department,
            graduationYear: input.graduationYear,
            cgpa: input.cgpa
          },
          { actorUserId: userSub, actorRole: 'STUDENT', requestId }
        );
        return jsonSuccess(
          { user: profile, userConfirmed, verificationRequired: !userConfirmed },
          { requestId },
          201,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      if (method === 'POST' && path.endsWith('/auth/confirm-otp')) {
        const input = confirmOtpSchema.parse(parseJsonBody(event));
        const result = await deps.cognitoAuthService.confirmOtp(input.email, input.otp);
        return jsonSuccess(result, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/auth/resend-otp')) {
        const input = resendOtpSchema.parse(parseJsonBody(event));
        const result = await deps.cognitoAuthService.resendOtp(input.email);
        return jsonSuccess(result, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/auth/login/start')) {
        const input = loginStartSchema.parse(parseJsonBody(event));
        const result = await deps.cognitoAuthService.startEmailOtpLogin(input.email);
        return jsonSuccess(result, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/auth/login/verify')) {
        const input = loginVerifySchema.parse(parseJsonBody(event));
        const tokens = await deps.cognitoAuthService.verifyEmailOtpLogin(
          input.email,
          input.session,
          input.otp
        );
        return jsonSuccess(tokens, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/auth/login/password')) {
        const input = loginPasswordSchema.parse(parseJsonBody(event));
        const tokens = await deps.cognitoAuthService.loginWithPassword(
          input.email,
          input.password
        );
        return jsonSuccess(tokens, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/auth/password/forgot')) {
        const input = forgotPasswordSchema.parse(parseJsonBody(event));
        if (!deps.passwordResetService) {
          throw new AppError('RESET_UNAVAILABLE', 'Password reset is not configured.', 503);
        }
        const result = await deps.passwordResetService.requestCode(input.email);
        return jsonSuccess(result, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/auth/password/verify-otp')) {
        const input = verifyResetOtpSchema.parse(parseJsonBody(event));
        if (!deps.passwordResetService) {
          throw new AppError('RESET_UNAVAILABLE', 'Password reset is not configured.', 503);
        }
        const result = await deps.passwordResetService.verifyCode(input.email, input.otp);
        return jsonSuccess(result, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/auth/password/reset')) {
        const input = resetPasswordSchema.parse(parseJsonBody(event));
        if (!deps.passwordResetService) {
          throw new AppError('RESET_UNAVAILABLE', 'Password reset is not configured.', 503);
        }
        const result = await deps.passwordResetService.resetPassword(input);
        return jsonSuccess(result, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/auth/password/set')) {
        const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);
        const input = setPasswordSchema.parse(parseJsonBody(event));
        if (!deps.passwordResetService) {
          throw new AppError('RESET_UNAVAILABLE', 'Password reset is not configured.', 503);
        }
        const result = await deps.passwordResetService.resetPassword({
          email: actor.email,
          resetToken: input.resetToken,
          newPassword: input.newPassword
        });
        await deps.auditRepo.recordEvent({
          eventId: randomUUID(),
          actorUserId: actor.userId,
          actorRole: actor.role,
          action: 'USER_PASSWORD_UPDATED',
          entityType: 'USER',
          entityId: actor.userId,
          timestamp: new Date().toISOString(),
          requestId,
          outcome: 'SUCCESS'
        });
        return jsonSuccess(result, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/auth/refresh')) {
        const input = refreshSchema.parse(parseJsonBody(event));
        const tokens = await deps.cognitoAuthService.refreshSession(input.refreshToken);
        return jsonSuccess(tokens, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'GET' && path.endsWith('/auth/me')) {
        const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);
        const profile = await deps.userRepo.getUserById(actor.userId);
        return jsonSuccess(profile, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      throw new NotFoundError('Route not found.');
    });
  };
}

let defaultHandler: ReturnType<typeof createAuthHandler> | null = null;

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!defaultHandler) {
    const env = getEnv();
    const docClient = getDynamoDocClient(env.AWS_REGION);
    const cognitoAuthService = new CognitoAuthService(
      env.AWS_REGION,
      env.COGNITO_USER_POOL_ID,
      env.COGNITO_CLIENT_ID
    );
    const userRepo = new UserRepository(docClient, env.DYNAMODB_TABLE_NAME);
    defaultHandler = createAuthHandler({
      cognitoAuthService,
      userRepo,
      auditRepo: new AuditRepoImpl(docClient, env.DYNAMODB_TABLE_NAME),
      jwtVerifier: createCognitoJwtVerifier({
        region: env.AWS_REGION,
        userPoolId: env.COGNITO_USER_POOL_ID,
        clientId: env.COGNITO_CLIENT_ID
      }),
      passwordResetService: new PasswordResetService(
        new PasswordResetRepository(docClient, env.DYNAMODB_TABLE_NAME),
        userRepo,
        new SESClient({ region: env.AWS_REGION }),
        env.SES_SENDER_EMAIL,
        cognitoAuthService,
        env.CURSOR_SIGNING_SALT
      )
    });
  }
  return defaultHandler(event);
}
