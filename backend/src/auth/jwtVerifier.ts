import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JWK } from 'jose';
import { UnauthorizedError } from '../shared/errors.js';

export interface VerifiedJwtClaims {
  sub: string;
  email?: string;
  tokenUse: 'id' | 'access';
}

export interface JwtVerifierConfig {
  region: string;
  userPoolId: string;
  clientId: string;
  localJwks?: { keys: JWK[] };
}

export interface JwtVerifier {
  verify(token: string): Promise<VerifiedJwtClaims>;
}

/**
 * Verifies Cognito JWT signatures, issuer, audience/client_id, expiry, and token_use.
 */
export function createCognitoJwtVerifier(config: JwtVerifierConfig): JwtVerifier {
  const issuer = `https://cognito-idp.${config.region}.amazonaws.com/${config.userPoolId}`;
  const jwks = config.localJwks
    ? createLocalJWKSet(config.localJwks)
    : createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));

  return {
    async verify(token: string): Promise<VerifiedJwtClaims> {
      if (!token || token.trim().length === 0) {
        throw new UnauthorizedError('Missing bearer token.');
      }

      try {
        const { payload } = await jwtVerify(token, jwks, {
          issuer,
          algorithms: ['RS256']
        });

        const tokenUse = payload.token_use;
        if (tokenUse !== 'id' && tokenUse !== 'access') {
          throw new UnauthorizedError('Invalid token_use.');
        }

        if (tokenUse === 'id' && payload.aud !== config.clientId) {
          throw new UnauthorizedError('Invalid token audience.');
        }

        if (tokenUse === 'access' && payload.client_id !== config.clientId) {
          throw new UnauthorizedError('Invalid client_id.');
        }

        if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
          throw new UnauthorizedError('Missing token subject.');
        }

        const result: VerifiedJwtClaims = {
          sub: payload.sub,
          tokenUse
        };
        if (typeof payload.email === 'string') {
          result.email = payload.email;
        }
        return result;
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          throw err;
        }
        throw new UnauthorizedError('Invalid or expired token.');
      }
    }
  };
}
