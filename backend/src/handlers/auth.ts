import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import type { AuditRepository } from '../repositories/auditRepository.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { UserRepository } from '../repositories/userRepository.js';
import { AuditRepository as AuditRepoImpl } from '../repositories/auditRepository.js';
import { CognitoAuthService } from '../services/cognitoAuthService.js';
import { getEnv } from '../shared/env.js';
import { NotFoundError } from '../shared/errors.js';
import { InMemoryRateLimiter } from '../shared/rateLimiter.js';
import { jsonSuccess } from '../shared/response.js';

const authIpLimiter = new InMemoryRateLimiter(20, 60_000);
import {
  confirmOtpSchema,
  loginStartSchema,
  loginVerifySchema,
  refreshSchema,
  resendOtpSchema,
  signupSchema
} from '../validation/authSchemas.js';
import { parseJsonBody, withHttpErrorBoundary } from './httpUtils.js';

export interface AuthHandlerDeps {
  cognitoAuthService: CognitoAuthService;
  userRepo: Pick<UserRepository, 'createUser' | 'getUserById' | 'getUserByEmail'>;
  auditRepo: Pick<AuditRepository, 'recordEvent'>;
  jwtVerifier: JwtVerifier;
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
          input.fullName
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
    defaultHandler = createAuthHandler({
      cognitoAuthService: new CognitoAuthService(
        env.AWS_REGION,
        env.COGNITO_USER_POOL_ID,
        env.COGNITO_CLIENT_ID
      ),
      userRepo: new UserRepository(docClient, env.DYNAMODB_TABLE_NAME),
      auditRepo: new AuditRepoImpl(docClient, env.DYNAMODB_TABLE_NAME),
      jwtVerifier: createCognitoJwtVerifier({
        region: env.AWS_REGION,
        userPoolId: env.COGNITO_USER_POOL_ID,
        clientId: env.COGNITO_CLIENT_ID
      })
    });
  }
  return defaultHandler(event);
}
