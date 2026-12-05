import { describe, expect, it, beforeAll } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { UnauthorizedError } from '../src/shared/errors.js';

describe('Cognito JWT Verifier', () => {
  const region = 'ap-south-1';
  const userPoolId = 'ap-south-1_TestPool1';
  const clientId = 'test-app-client-id';
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;

  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let jwks: { keys: JWK[] };

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const publicJwk = await exportJWK(pair.publicKey);
    publicJwk.kid = 'kid-1';
    publicJwk.use = 'sig';
    publicJwk.alg = 'RS256';
    jwks = { keys: [publicJwk] };
  });

  it('accepts a valid signed Cognito ID token', async () => {
    const token = await new SignJWT({
      sub: 'user-123',
      email: 'student@campus.edu',
      token_use: 'id',
      aud: clientId
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'kid-1' })
      .setIssuer(issuer)
      .setExpirationTime('10m')
      .sign(privateKey);

    const verifier = createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks });
    const claims = await verifier.verify(token);
    expect(claims.sub).toBe('user-123');
    expect(claims.email).toBe('student@campus.edu');
    expect(claims.tokenUse).toBe('id');
  });

  it('accepts a valid signed Cognito access token with client_id', async () => {
    const token = await new SignJWT({
      sub: 'user-456',
      token_use: 'access',
      client_id: clientId
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'kid-1' })
      .setIssuer(issuer)
      .setExpirationTime('10m')
      .sign(privateKey);

    const verifier = createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks });
    const claims = await verifier.verify(token);
    expect(claims.sub).toBe('user-456');
    expect(claims.tokenUse).toBe('access');
  });

  it('rejects unsigned, expired, wrong-issuer, wrong-audience, and wrong token_use tokens', async () => {
    const verifier = createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks });

    // unsigned alg: none
    const unsignedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const unsignedPayload = Buffer.from(
      JSON.stringify({ sub: 'hacker', iss: issuer, aud: clientId, token_use: 'id', 'cognito:groups': ['TPO'] })
    ).toString('base64url');
    await expect(verifier.verify(`${unsignedHeader}.${unsignedPayload}.`)).rejects.toThrow(UnauthorizedError);

    // expired
    const expired = await new SignJWT({ sub: 'u1', token_use: 'id', aud: clientId })
      .setProtectedHeader({ alg: 'RS256', kid: 'kid-1' })
      .setIssuer(issuer)
      .setExpirationTime('-5m')
      .sign(privateKey);
    await expect(verifier.verify(expired)).rejects.toThrow(UnauthorizedError);

    // wrong issuer
    const wrongIss = await new SignJWT({ sub: 'u1', token_use: 'id', aud: clientId })
      .setProtectedHeader({ alg: 'RS256', kid: 'kid-1' })
      .setIssuer('https://evil.example.com')
      .setExpirationTime('5m')
      .sign(privateKey);
    await expect(verifier.verify(wrongIss)).rejects.toThrow(UnauthorizedError);

    // wrong audience / client_id
    const wrongAud = await new SignJWT({ sub: 'u1', token_use: 'id', aud: 'other-client' })
      .setProtectedHeader({ alg: 'RS256', kid: 'kid-1' })
      .setIssuer(issuer)
      .setExpirationTime('5m')
      .sign(privateKey);
    await expect(verifier.verify(wrongAud)).rejects.toThrow(UnauthorizedError);

    // wrong token_use
    const wrongUse = await new SignJWT({ sub: 'u1', token_use: 'refresh', aud: clientId })
      .setProtectedHeader({ alg: 'RS256', kid: 'kid-1' })
      .setIssuer(issuer)
      .setExpirationTime('5m')
      .sign(privateKey);
    await expect(verifier.verify(wrongUse)).rejects.toThrow(UnauthorizedError);
  });
});
