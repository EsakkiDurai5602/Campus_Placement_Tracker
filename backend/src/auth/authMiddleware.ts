import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { JwtVerifier } from './jwtVerifier.js';
import type { UserRepository } from '../repositories/userRepository.js';
import { ForbiddenError, UnauthorizedError } from '../shared/errors.js';
import type { AuthContext } from '../types/domain.js';

export function extractBearerToken(event: APIGatewayProxyEventV2): string {
  const authHeader = event.headers.authorization ?? event.headers.Authorization;
  if (!authHeader) {
    throw new UnauthorizedError('Missing Authorization header.');
  }
  const [scheme, token] = authHeader.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    throw new UnauthorizedError('Invalid Authorization header format.');
  }
  return token;
}

/**
 * Verifies the Cognito JWT and resolves the authoritative user profile & role from DynamoDB.
 */
export async function authenticateRequest(
  event: APIGatewayProxyEventV2,
  jwtVerifier: JwtVerifier,
  userRepo: Pick<UserRepository, 'getUserById'>
): Promise<AuthContext> {
  const token = extractBearerToken(event);
  const claims = await jwtVerifier.verify(token);
  const user = await userRepo.getUserById(claims.sub);

  if (!user) {
    throw new UnauthorizedError('User profile not found.');
  }
  if (user.status !== 'ACTIVE') {
    throw new ForbiddenError('Account is disabled.');
  }

  return {
    userId: user.userId,
    email: user.email,
    role: user.role,
    status: user.status,
    tokenUse: claims.tokenUse
  };
}
