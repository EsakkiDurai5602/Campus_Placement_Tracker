import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createCognitoJwtVerifier } from '../src/auth/jwtVerifier.js';
import { createApplicationsHandler } from '../src/handlers/applications.js';
import { createAuthHandler } from '../src/handlers/auth.js';
import { ChatRepository } from '../src/repositories/chatRepository.js';
import { CognitoAuthService } from '../src/services/cognitoAuthService.js';
import {
  DEMO_RECRUITERS,
  DEMO_STUDENTS,
  DEMO_TPO_EMAIL,
  seedDemoDataset,
  selectDemoRecruiterForDrive
} from '../src/scripts/seedDemoData.js';
import { resetEnvCache } from '../src/shared/env.js';
import type { Application, ChatMessage, PlacementDrive, UserProfile } from '../src/types/domain.js';

function makeEvent(
  method: 'GET' | 'POST',
  path: string,
  options: {
    body?: unknown;
    token?: string;
    pathParameters?: Record<string, string>;
  } = {}
): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: `${method} ${path}`,
    rawPath: path,
    rawQueryString: '',
    headers: {
      origin: 'http://localhost:3000',
      'content-type': 'application/json',
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {})
    },
    ...(options.pathParameters ? { pathParameters: options.pathParameters } : {}),
    requestContext: {
      accountId: '123456789012',
      apiId: 'api-1',
      domainName: 'api.example.com',
      domainPrefix: 'api',
      http: {
        method,
        path,
        protocol: 'HTTP/1.1',
        sourceIp: '10.0.0.10',
        userAgent: 'vitest'
      },
      requestId: 'req-pw-chat-1',
      routeKey: `${method} ${path}`,
      stage: '$default',
      time: '11/Dec/2026:07:00:00 +0000',
      timeEpoch: 1796972400000
    },
    isBase64Encoded: false,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  };
}

describe('Password Auth, Chat Endpoints, and Demo Seed Metadata', () => {
  const region = 'ap-southeast-2';
  const userPoolId = 'ap-southeast-2_TestPool';
  const clientId = 'client-test-pw';

  let publicJwk: JWK;
  let studentToken: string;
  let otherStudentToken: string;
  let recruiterToken: string;
  let unassignedRecruiterToken: string;
  let tpoToken: string;

  beforeAll(async () => {
    process.env.AWS_REGION = region;
    process.env.DYNAMODB_TABLE_NAME = 'placetrack-test';
    process.env.COGNITO_USER_POOL_ID = userPoolId;
    process.env.COGNITO_CLIENT_ID = clientId;
    process.env.CURSOR_SIGNING_SALT = 'test-salt-12345678';
    resetEnvCache();

    const { publicKey, privateKey } = await generateKeyPair('RS256');
    publicJwk = await exportJWK(publicKey);
    publicJwk.kid = 'kid-pw-chat';
    publicJwk.alg = 'RS256';
    publicJwk.use = 'sig';

    const iss = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;
    const mint = (sub: string, email: string) =>
      new SignJWT({ email, token_use: 'id' })
        .setProtectedHeader({ alg: 'RS256', kid: 'kid-pw-chat' })
        .setIssuer(iss)
        .setAudience(clientId)
        .setSubject(sub)
        .setExpirationTime('1h')
        .sign(privateKey);

    studentToken = await mint('stu-1', 'esakkidurai5600+student1@gmail.com');
    otherStudentToken = await mint('stu-2', 'esakkidurai5600+student2@gmail.com');
    recruiterToken = await mint('rec-1', 'esakkidurai5600+recruiter1@gmail.com');
    unassignedRecruiterToken = await mint('rec-2', 'esakkidurai5600+recruiter2@gmail.com');
    tpoToken = await mint('tpo-1', DEMO_TPO_EMAIL);
  });

  it('returns the newest chat messages in chronological order', async () => {
    const docClient = {
      send: vi.fn(async (_command: QueryCommand) => ({
        Items: [
          {
            messageId: 'message-newer',
            applicationId: 'app-1',
            driveId: 'drive-1',
            senderUserId: 'rec-1',
            senderName: 'Recruiter',
            senderRole: 'RECRUITER',
            body: 'Second',
            createdAt: '2026-12-11T00:02:00.000Z'
          },
          {
            messageId: 'message-older',
            applicationId: 'app-1',
            driveId: 'drive-1',
            senderUserId: 'stu-1',
            senderName: 'Student',
            senderRole: 'STUDENT',
            body: 'First',
            createdAt: '2026-12-11T00:01:00.000Z'
          }
        ]
      }))
    };
    const chatRepo = new ChatRepository(docClient as never, 'placetrack-test');

    const messages = await chatRepo.listMessages('app-1');

    expect(messages.map((message) => message.messageId)).toEqual([
      'message-older',
      'message-newer'
    ]);
    expect(docClient.send.mock.calls[0]?.[0]).toBeInstanceOf(QueryCommand);
    expect(docClient.send.mock.calls[0]?.[0].input.ScanIndexForward).toBe(false);
  });

  it('supports password login, signup with password, forgot/reset password, and authenticated password set', async () => {
    const cognitoCalls: Array<{ cmdName: string; input: Record<string, unknown> }> = [];
    const mockCognitoClient = {
      send: vi.fn(async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
        const cmdName = command.constructor.name;
        cognitoCalls.push({ cmdName, input: command.input });
        if (cmdName === 'SignUpCommand') {
          return { UserSub: 'stu-pw-1', UserConfirmed: false };
        }
        if (cmdName === 'InitiateAuthCommand' && command.input.AuthFlow === 'USER_PASSWORD_AUTH') {
          const pw = (command.input.AuthParameters as Record<string, string>).PASSWORD;
          if (pw !== 'ValidPass123') {
            throw Object.assign(new Error('Incorrect username or password.'), {
              name: 'NotAuthorizedException'
            });
          }
          return {
            AuthenticationResult: {
              AccessToken: 'acc-pw',
              IdToken: studentToken,
              RefreshToken: 'ref-pw',
              ExpiresIn: 3600
            }
          };
        }
        return {};
      })
    };

    const cognitoService = new CognitoAuthService(
      region,
      userPoolId,
      clientId,
      mockCognitoClient as never
    );
    const passwordResetService = {
      requestCode: vi.fn(async () => ({ sent: true })),
      verifyCode: vi.fn(async () => ({ resetToken: 'verified-reset-token-12345678901234567890' })),
      resetPassword: vi.fn(async () => ({ reset: true }))
    };
    const auditRepo = { recordEvent: vi.fn(async () => undefined) };

    const authHandler = createAuthHandler({
      cognitoAuthService: cognitoService,
      userRepo: {
        createUser: vi.fn(async (input) => ({
          ...input,
          status: 'ACTIVE',
          createdAt: '2026-12-11T00:00:00.000Z',
          updatedAt: '2026-12-11T00:00:00.000Z'
        })),
        getUserById: vi.fn(async (id) =>
          id === 'stu-1'
            ? {
                userId: 'stu-1',
                email: 'esakkidurai5600+student1@gmail.com',
                fullName: 'Student 1',
                role: 'STUDENT' as const,
                status: 'ACTIVE' as const,
                createdAt: '2026-12-11T00:00:00.000Z',
                updatedAt: '2026-12-11T00:00:00.000Z'
              }
            : null
        ),
        getUserByEmail: vi.fn(async () => null)
      },
      auditRepo,
      passwordResetService,
      jwtVerifier: createCognitoJwtVerifier({
        region,
        userPoolId,
        clientId,
        localJwks: { keys: [publicJwk] }
      })
    });

    // 1. Signup with password forwards Password to Cognito SignUpCommand
    const signupRes = await authHandler(
      makeEvent('POST', '/api/v1/auth/signup', {
        body: {
          email: 'esakkidurai5600+student1@gmail.com',
          fullName: 'Student 1',
          password: 'ValidPass123',
          department: 'CSE',
          cgpa: 8.5
        }
      })
    );
    expect(signupRes.statusCode).toBe(201);
    expect(cognitoCalls[0]?.input.Password).toBe('ValidPass123');

    // 2. Password login success & invalid password rejection
    const okLogin = await authHandler(
      makeEvent('POST', '/api/v1/auth/login/password', {
        body: { email: 'esakkidurai5600+student1@gmail.com', password: 'ValidPass123' }
      })
    );
    expect(okLogin.statusCode).toBe(200);
    expect(JSON.parse(okLogin.body!).data.idToken).toBe(studentToken);

    const badLogin = await authHandler(
      makeEvent('POST', '/api/v1/auth/login/password', {
        body: { email: 'esakkidurai5600+student1@gmail.com', password: 'WrongPassword1' }
      })
    );
    expect(badLogin.statusCode).toBe(401);

    // 3. Forgot & reset password endpoints
    const forgotRes = await authHandler(
      makeEvent('POST', '/api/v1/auth/password/forgot', {
        body: { email: 'esakkidurai5600+student1@gmail.com' }
      })
    );
    expect(forgotRes.statusCode).toBe(200);

    const verifyResetRes = await authHandler(
      makeEvent('POST', '/api/v1/auth/password/verify-otp', {
        body: { email: 'esakkidurai5600+student1@gmail.com', otp: '123456' }
      })
    );
    expect(verifyResetRes.statusCode).toBe(200);
    const weakResetRes = await authHandler(
      makeEvent('POST', '/api/v1/auth/password/reset', {
        body: {
          email: 'esakkidurai5600+student1@gmail.com',
          resetToken: 'verified-reset-token-12345678901234567890',
          newPassword: 'UpdatedPass123'
        }
      })
    );
    expect(weakResetRes.statusCode).toBe(400);
    expect(passwordResetService.resetPassword).not.toHaveBeenCalled();
    const resetRes = await authHandler(
      makeEvent('POST', '/api/v1/auth/password/reset', {
        body: {
          email: 'esakkidurai5600+student1@gmail.com',
          resetToken: 'verified-reset-token-12345678901234567890',
          newPassword: 'UpdatedPass123!'
        }
      })
    );
    expect(resetRes.statusCode).toBe(200);
    expect(passwordResetService.resetPassword).toHaveBeenCalledWith({
      email: 'esakkidurai5600+student1@gmail.com',
      resetToken: 'verified-reset-token-12345678901234567890',
      newPassword: 'UpdatedPass123!'
    });

    // 4. Authenticated set password requires Bearer token
    const unauthSet = await authHandler(
      makeEvent('POST', '/api/v1/auth/password/set', { body: { newPassword: 'UpdatedPass123' } })
    );
    expect(unauthSet.statusCode).toBe(401);

    const setWithoutVerifiedOtp = await authHandler(
      makeEvent('POST', '/api/v1/auth/password/set', {
        token: studentToken,
        body: { newPassword: 'UpdatedPass123!' }
      })
    );
    expect(setWithoutVerifiedOtp.statusCode).toBe(400);
    expect(passwordResetService.resetPassword).toHaveBeenCalledTimes(1);

    const authSet = await authHandler(
      makeEvent('POST', '/api/v1/auth/password/set', {
        token: studentToken,
        body: {
          resetToken: 'verified-reset-token-12345678901234567890',
          newPassword: 'UpdatedPass123!'
        }
      })
    );
    expect(authSet.statusCode).toBe(200);
    expect(passwordResetService.resetPassword).toHaveBeenLastCalledWith({
      email: 'esakkidurai5600+student1@gmail.com',
      resetToken: 'verified-reset-token-12345678901234567890',
      newPassword: 'UpdatedPass123!'
    });
    expect(auditRepo.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'USER_PASSWORD_UPDATED', outcome: 'SUCCESS' })
    );
  });

  it('allows real-time chat strictly between applicant student and assigned recruiter while blocking others and XSS', async () => {
    const users = new Map<string, UserProfile>([
      [
        'stu-1',
        {
          userId: 'stu-1',
          email: 'esakkidurai5600+student1@gmail.com',
          fullName: 'Aarav Sharma',
          role: 'STUDENT',
          status: 'ACTIVE',
          createdAt: '2026-12-11T00:00:00.000Z',
          updatedAt: '2026-12-11T00:00:00.000Z'
        }
      ],
      [
        'stu-2',
        {
          userId: 'stu-2',
          email: 'esakkidurai5600+student2@gmail.com',
          fullName: 'Divya Krishnan',
          role: 'STUDENT',
          status: 'ACTIVE',
          createdAt: '2026-12-11T00:00:00.000Z',
          updatedAt: '2026-12-11T00:00:00.000Z'
        }
      ],
      [
        'rec-1',
        {
          userId: 'rec-1',
          email: 'esakkidurai5600+recruiter1@gmail.com',
          fullName: 'Priya Nair',
          role: 'RECRUITER',
          status: 'ACTIVE',
          companyName: 'Acme Cloud Systems',
          createdAt: '2026-12-11T00:00:00.000Z',
          updatedAt: '2026-12-11T00:00:00.000Z'
        }
      ],
      [
        'rec-2',
        {
          userId: 'rec-2',
          email: 'esakkidurai5600+recruiter2@gmail.com',
          fullName: 'Arjun Mehta',
          role: 'RECRUITER',
          status: 'ACTIVE',
          companyName: 'Vertex Robotics',
          createdAt: '2026-12-11T00:00:00.000Z',
          updatedAt: '2026-12-11T00:00:00.000Z'
        }
      ],
      [
        'tpo-1',
        {
          userId: 'tpo-1',
          email: DEMO_TPO_EMAIL,
          fullName: 'TPO Admin',
          role: 'TPO',
          status: 'ACTIVE',
          createdAt: '2026-12-11T00:00:00.000Z',
          updatedAt: '2026-12-11T00:00:00.000Z'
        }
      ]
    ]);

    const drive: PlacementDrive = {
      driveId: 'drv-acme-1',
      companyName: 'Acme Cloud Systems',
      companyNameLower: 'acme cloud systems',
      roleTitle: 'Cloud Engineer',
      description: 'Cloud role',
      eligibility: { minCgpa: 7.0, allowedDepartments: ['CSE'] },
      locations: ['Bengaluru'],
      requiredDocuments: ['RESUME'],
      assignedRecruiterIds: ['rec-1'],
      openAt: '2026-12-01T00:00:00.000Z',
      closeAt: '2027-06-30T00:00:00.000Z',
      status: 'PUBLISHED',
      createdBy: 'tpo-1',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z'
    };

    const application: Application = {
      applicationId: 'app-chat-1',
      driveId: 'drv-acme-1',
      studentId: 'stu-1',
      studentEmail: 'esakkidurai5600+student1@gmail.com',
      studentName: 'Aarav Sharma',
      status: 'SHORTLISTED',
      createdAt: '2026-12-10T01:00:00.000Z',
      updatedAt: '2026-12-10T01:00:00.000Z'
    };

    const savedMessages: ChatMessage[] = [];
    const publishToUsers = vi.fn(async () => undefined);
    const notifyUser = vi.fn(async () => ({
      notification: {
        notificationId: 'notif-1',
        userId: 'rec-1',
        type: 'CHAT_MESSAGE',
        title: 'msg',
        message: 'msg',
        entityType: 'APPLICATION',
        entityId: 'app-chat-1',
        read: false,
        createdAt: '2026-12-11T00:00:00.000Z'
      },
      emailSent: false
    }));

    const handler = createApplicationsHandler({
      userRepo: { getUserById: vi.fn(async (id) => users.get(id) ?? null) },
      driveRepo: {
        getDriveById: vi.fn(async (id) => (id === drive.driveId ? drive : null)),
        listDrivesByRecruiter: vi.fn(async (recId) => ({
          items: recId === 'rec-1' ? [drive] : []
        }))
      },
      chatRepo: {
        sendMessage: vi.fn(async (input) => {
          const msg: ChatMessage = {
            messageId: `msg-${savedMessages.length + 1}`,
            createdAt: new Date(1796972400000 + savedMessages.length * 1000).toISOString(),
            ...input
          };
          savedMessages.push(msg);
          return msg;
        }),
        listMessages: vi.fn(async () => savedMessages),
        getLatestMessage: vi.fn(async () => savedMessages[savedMessages.length - 1])
      },
      applicationRepo: {
        createApplication: vi.fn(),
        getApplicationById: vi.fn(async (id) => (id === application.applicationId ? application : null)),
        listApplicationsByDrive: vi.fn(async (driveId) => ({
          items: driveId === drive.driveId ? [application] : []
        })),
        listApplicationsByStudent: vi.fn(async (stuId) => ({
          items: stuId === 'stu-1' ? [application] : []
        })),
        updateApplicationStatus: vi.fn(),
        createRound: vi.fn(),
        listRounds: vi.fn(),
        updateRound: vi.fn(),
        issueOffer: vi.fn(),
        getOffer: vi.fn()
      },
      notificationService: { notifyUser },
      realtimeService: { publishToUsers },
      dashboardRepo: {
        incrementApplicationCreated: vi.fn(async () => undefined),
        recordStatusTransition: vi.fn(async () => undefined)
      },
      jwtVerifier: createCognitoJwtVerifier({
        region,
        userPoolId,
        clientId,
        localJwks: { keys: [publicJwk] }
      })
    });

    // Student sends a message -> saved + pushed via WebSocket to assigned recruiter
    const sendRes = await handler(
      makeEvent('POST', '/api/v1/applications/app-chat-1/messages', {
        token: studentToken,
        pathParameters: { applicationId: 'app-chat-1' },
        body: { body: 'Hello, looking forward to the technical round!' }
      })
    );
    expect(sendRes.statusCode).toBe(201);
    expect(publishToUsers).toHaveBeenCalledWith(
      ['stu-1', 'rec-1'],
      expect.objectContaining({ type: 'CHAT_MESSAGE', applicationId: 'app-chat-1' })
    );

    // Assigned recruiter replies
    const replyRes = await handler(
      makeEvent('POST', '/api/v1/applications/app-chat-1/messages', {
        token: recruiterToken,
        pathParameters: { applicationId: 'app-chat-1' },
        body: { body: 'Great! Please join 5 minutes early.' }
      })
    );
    expect(replyRes.statusCode).toBe(201);

    // Conversations list works for owning student and assigned recruiter, blocked for TPO
    const recConvs = await handler(
      makeEvent('GET', '/api/v1/chat/conversations', { token: recruiterToken })
    );
    expect(recConvs.statusCode).toBe(200);
    expect(JSON.parse(recConvs.body!).data).toHaveLength(1);
    expect(JSON.parse(recConvs.body!).data[0].lastMessage.body).toContain('join 5 minutes early');

    const tpoConvs = await handler(
      makeEvent('GET', '/api/v1/chat/conversations', { token: tpoToken })
    );
    expect(tpoConvs.statusCode).toBe(403);

    // Unassigned recruiter & other student strictly denied (403)
    const deniedRec = await handler(
      makeEvent('GET', '/api/v1/applications/app-chat-1/messages', {
        token: unassignedRecruiterToken,
        pathParameters: { applicationId: 'app-chat-1' }
      })
    );
    expect(deniedRec.statusCode).toBe(403);

    const deniedStu = await handler(
      makeEvent('POST', '/api/v1/applications/app-chat-1/messages', {
        token: otherStudentToken,
        pathParameters: { applicationId: 'app-chat-1' },
        body: { body: 'Trying to snoop' }
      })
    );
    expect(deniedStu.statusCode).toBe(403);

    // XSS payload rejected (400)
    const xssRes = await handler(
      makeEvent('POST', '/api/v1/applications/app-chat-1/messages', {
        token: studentToken,
        pathParameters: { applicationId: 'app-chat-1' },
        body: { body: '<script>alert(1)</script>' }
      })
    );
    expect(xssRes.statusCode).toBe(400);
  });

  it('defines exact 10 seeded students, 4 seeded recruiters, and preserved TPO email', () => {
    expect(DEMO_TPO_EMAIL).toBe('trainingandplacement543@gmail.com');
    expect(DEMO_STUDENTS).toHaveLength(10);
    expect(DEMO_STUDENTS[0]?.email).toBe('esakkidurai5600+student1@gmail.com');
    expect(DEMO_STUDENTS[9]?.email).toBe('esakkidurai5600+student10@gmail.com');
    expect(DEMO_RECRUITERS).toHaveLength(4);
    expect(DEMO_RECRUITERS[0]?.email).toBe('esakkidurai5600+recruiter1@gmail.com');
    expect(DEMO_RECRUITERS[0]?.fullName).toBe('Priya Nair');
    expect(DEMO_RECRUITERS[1]?.fullName).toBe('Arjun Mehta');
  });

  it('assigns Techex/Techix drives to Priya for application chats', () => {
    const recruiters = DEMO_RECRUITERS.map((recruiter, index) => ({
      userId: `rec-${index + 1}`,
      email: recruiter.email,
      fullName: recruiter.fullName,
      role: 'RECRUITER' as const,
      status: 'ACTIVE' as const,
      companyName: recruiter.companyName,
      createdAt: '2026-12-11T00:00:00.000Z',
      updatedAt: '2026-12-11T00:00:00.000Z'
    }));

    expect(selectDemoRecruiterForDrive('Techex', recruiters, 1)).toBe(recruiters[0]);
    expect(selectDemoRecruiterForDrive('Techix', recruiters, 2)).toBe(recruiters[0]);
    expect(selectDemoRecruiterForDrive('Vertex Robotics', recruiters, 0)).toBe(recruiters[1]);
  });

  it('creates the configured TPO on a fresh pool instead of using a placeholder user ID', async () => {
    const cognitoCalls: Array<{ name: string; input: Record<string, unknown> }> = [];
    const profileItems: Record<string, unknown>[] = [];
    const cognito = {
      send: vi.fn(async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
        cognitoCalls.push({ name: command.constructor.name, input: command.input });
        if (command.constructor.name === 'ListUsersCommand') return { Users: [] };
        if (command.constructor.name === 'SignUpCommand') {
          return {
            UserSub: `sub-${String(command.input.Username)}`,
            UserConfirmed: false
          };
        }
        return {};
      })
    };
    const docClient = {
      send: vi.fn(async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
        if (command.constructor.name === 'GetCommand') return {};
        if (command.constructor.name === 'ScanCommand') return { Items: [] };
        if (command.constructor.name === 'PutCommand') {
          profileItems.push(command.input.Item as Record<string, unknown>);
        }
        return {};
      })
    };

    const result = await seedDemoDataset({
      docClient: docClient as never,
      cognito: cognito as never,
      tableName: 'placetrack-test',
      userPoolId,
      clientId,
      password: 'ValidPass123',
      confirm: true
    });

    expect(result.tpoUserId).toBe(`sub-${DEMO_TPO_EMAIL}`);
    expect(
      cognitoCalls.some(
        (call) =>
          call.name === 'AdminAddUserToGroupCommand' &&
          call.input.Username === DEMO_TPO_EMAIL &&
          call.input.GroupName === 'TPO'
      )
    ).toBe(true);
    expect(profileItems).toContainEqual(
      expect.objectContaining({ userId: result.tpoUserId, role: 'TPO', email: DEMO_TPO_EMAIL })
    );
  });
});
