import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { NotificationService } from '../src/services/notificationService.js';
import { RealtimeService } from '../src/services/realtimeService.js';
import { createWebsocketHandler } from '../src/handlers/websocket.js';
import { resetEnvCache } from '../src/shared/env.js';

describe('Notifications (In-App + SES) & WebSocket Real-Time Updates', () => {
  const region = 'ap-south-1';
  const userPoolId = 'ap-south-1_TestPool1';
  const clientId = 'test-client-1';
  const issuer = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;

  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let jwks: { keys: JWK[] };

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = await exportJWK(pair.publicKey);
    jwk.kid = 'k1';
    jwk.use = 'sig';
    jwk.alg = 'RS256';
    jwks = { keys: [jwk] };
  });

  beforeEach(() => {
    resetEnvCache();
    process.env.APP_ENV = 'test';
    process.env.AWS_REGION = region;
    process.env.DYNAMODB_TABLE_NAME = 'placetrack-test';
    process.env.COGNITO_USER_POOL_ID = userPoolId;
    process.env.COGNITO_CLIENT_ID = clientId;
    process.env.ALLOWED_WEB_ORIGINS = 'http://localhost:3000';
    process.env.CURSOR_SIGNING_SALT = 'cursor-salt-test-1234567890123456';
    process.env.SES_SENDER_EMAIL = 'noreply@example.com';
    process.env.WS_API_ENDPOINT = 'https://ws.example.com/prod';
  });

  it('persists in-app notification and absorbs SES sandbox errors without throwing', async () => {
    const notificationRepo = {
      createNotification: vi.fn().mockResolvedValue({
        notificationId: 'n-1',
        userId: 'stu-1',
        type: 'STATUS_CHANGED',
        title: 'Shortlisted',
        message: 'You were shortlisted',
        entityType: 'APPLICATION',
        entityId: 'app-1',
        read: false,
        createdAt: '2026-12-05T00:00:00Z'
      })
    };
    const sesClient = {
      send: vi.fn().mockRejectedValueOnce(new Error('MessageRejected: Email address not verified'))
    };

    const svc = new NotificationService(notificationRepo as never, sesClient as never, 'noreply@example.com');
    const result = await svc.notifyUser({
      userId: 'stu-1',
      email: 'stu1@campus.edu',
      type: 'STATUS_CHANGED',
      title: 'Shortlisted',
      message: 'You were shortlisted',
      entityType: 'APPLICATION',
      entityId: 'app-1',
      sendEmail: true
    });

    expect(result.notification.notificationId).toBe('n-1');
    expect(result.emailSent).toBe(false);
    expect(notificationRepo.createNotification).toHaveBeenCalledTimes(1);

    const okSesClient = { send: vi.fn().mockResolvedValueOnce({}) };
    const okSvc = new NotificationService(
      notificationRepo as never,
      okSesClient as never,
      'noreply@example.com'
    );
    const okResult = await okSvc.notifyUser({
      userId: 'stu-1',
      email: 'stu1@campus.edu',
      type: 'STATUS_CHANGED',
      title: 'Shortlisted <Stage 2>',
      message: 'You were shortlisted & invited',
      entityType: 'APPLICATION',
      entityId: 'app-1',
      sendEmail: true
    });
    expect(okResult.emailSent).toBe(true);
    const sentCmd = okSesClient.send.mock.calls[0]?.[0];
    expect(sentCmd.input.Source).toBe('PlaceTrack Notifications <noreply@example.com>');
    expect(sentCmd.input.ReplyToAddresses).toEqual(['noreply@example.com']);
    expect(sentCmd.input.Message.Body.Html.Data).toContain('Shortlisted &lt;Stage 2&gt;');
    expect(sentCmd.input.Message.Body.Html.Data).toContain('shortlisted &amp; invited');
  });

  it('authenticates WebSocket $connect via JWT, removes on $disconnect, and cleans GoneException connections', async () => {
    const token = await new SignJWT({ sub: 'stu-1', email: 's1@campus.edu', token_use: 'id', aud: clientId })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setExpirationTime('10m')
      .sign(privateKey);

    const wsRepo = {
      saveConnection: vi.fn().mockResolvedValue(undefined),
      deleteConnection: vi.fn().mockResolvedValue(undefined),
      listConnectionsForUser: vi.fn().mockResolvedValue([
        { connectionId: 'conn-live', userId: 'stu-1' },
        { connectionId: 'conn-stale', userId: 'stu-1' }
      ])
    };
    const userRepo = {
      getUserById: vi.fn().mockResolvedValue({
        userId: 'stu-1',
        email: 's1@campus.edu',
        fullName: 'Student 1',
        role: 'STUDENT',
        status: 'ACTIVE',
        createdAt: '2026-12-05T00:00:00Z',
        updatedAt: '2026-12-05T00:00:00Z'
      })
    };

    const wsHandler = createWebsocketHandler({
      wsRepo: wsRepo as never,
      userRepo: userRepo as never,
      jwtVerifier: createCognitoJwtVerifier({ region, userPoolId, clientId, localJwks: jwks })
    });

    const baseWsEvent = {
      headers: {},
      requestContext: {
        routeKey: '$connect',
        connectionId: 'conn-1',
        eventType: 'CONNECT'
      },
      isBase64Encoded: false
    } as unknown as APIGatewayProxyWebsocketEventV2;

    // Missing JWT -> 401
    expect((await wsHandler(baseWsEvent)).statusCode).toBe(401);

    // Valid Sec-WebSocket-Protocol bearer.<jwt> -> 200
    const connectOk = await wsHandler({
      ...baseWsEvent,
      headers: { 'sec-websocket-protocol': `placetrack, bearer.${token}` }
    } as unknown as APIGatewayProxyWebsocketEventV2);
    expect(connectOk.statusCode).toBe(200);
    expect(wsRepo.saveConnection).toHaveBeenCalledWith('conn-1', 'stu-1', 'STUDENT');

    // Disconnect -> 200
    const disconnectOk = await wsHandler({
      ...baseWsEvent,
      requestContext: { routeKey: '$disconnect', connectionId: 'conn-1', eventType: 'DISCONNECT' }
    } as unknown as APIGatewayProxyWebsocketEventV2);
    expect(disconnectOk.statusCode).toBe(200);
    expect(wsRepo.deleteConnection).toHaveBeenCalledWith('conn-1');

    // RealtimeService posts and deletes stale GoneException connection
    const goneErr = new Error('Gone');
    goneErr.name = 'GoneException';
    const apiGwClient = {
      send: vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(goneErr)
    };
    const realtime = new RealtimeService(wsRepo as never, apiGwClient as never);
    await realtime.publishToUsers(['stu-1'], { type: 'APPLICATION_STATUS_CHANGED', applicationId: 'app-1', status: 'SHORTLISTED' });
    expect(apiGwClient.send).toHaveBeenCalledTimes(2);
    expect(wsRepo.deleteConnection).toHaveBeenCalledWith('conn-stale');
  });
});
