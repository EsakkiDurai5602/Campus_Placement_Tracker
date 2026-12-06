import { describe, expect, it, vi } from 'vitest';
import {
  AdminAddUserToGroupCommand,
  AdminConfirmSignUpCommand,
  AdminUpdateUserAttributesCommand,
  ConfirmSignUpCommand,
  InitiateAuthCommand,
  ResendConfirmationCodeCommand,
  RespondToAuthChallengeCommand,
  SignUpCommand
} from '@aws-sdk/client-cognito-identity-provider';
import { CognitoAuthService } from '../src/services/cognitoAuthService.js';
import {
  BadRequestError,
  ConflictError,
  TooManyRequestsError,
  UnauthorizedError
} from '../src/shared/errors.js';

function makeCognitoErr(name: string) {
  const err = new Error(name);
  err.name = name;
  return err;
}

describe('CognitoAuthService', () => {
  const makeClient = () => ({ send: vi.fn() });

  it('signs up passwordless student user, confirms OTP, and resends OTP', async () => {
    const client = makeClient();
    client.send
      .mockResolvedValueOnce({ UserSub: 'sub-1', UserConfirmed: false })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({});

    const svc = new CognitoAuthService('ap-south-1', 'pool-1', 'client-1', client as never);

    const signup = await svc.signup('s@campus.edu', 'Student Name');
    expect(signup).toEqual({ userSub: 'sub-1', userConfirmed: false });
    expect(client.send.mock.calls[0]?.[0]).toBeInstanceOf(SignUpCommand);

    expect(await svc.confirmOtp('s@campus.edu', '123456')).toEqual({ confirmed: true });
    expect(client.send.mock.calls[1]?.[0]).toBeInstanceOf(ConfirmSignUpCommand);

    expect(await svc.resendOtp('s@campus.edu')).toEqual({ sent: true });
    expect(client.send.mock.calls[2]?.[0]).toBeInstanceOf(ResendConfirmationCodeCommand);
  });

  it('initiates EMAIL_OTP USER_AUTH login, verifies OTP, and refreshes tokens', async () => {
    const client = makeClient();
    client.send
      .mockResolvedValueOnce({ ChallengeName: 'EMAIL_OTP', Session: 'sess-abc' })
      .mockResolvedValueOnce({
        AuthenticationResult: {
          AccessToken: 'acc-1',
          IdToken: 'id-1',
          RefreshToken: 'ref-1',
          ExpiresIn: 3600
        }
      })
      .mockResolvedValueOnce({
        AuthenticationResult: {
          AccessToken: 'acc-2',
          IdToken: 'id-2',
          ExpiresIn: 1800
        }
      });

    const svc = new CognitoAuthService('ap-south-1', 'pool-1', 'client-1', client as never);

    const start = await svc.startEmailOtpLogin('s@campus.edu');
    expect(start).toEqual({ challengeName: 'EMAIL_OTP', session: 'sess-abc' });
    expect(client.send.mock.calls[0]?.[0]).toBeInstanceOf(InitiateAuthCommand);

    const tokens = await svc.verifyEmailOtpLogin('s@campus.edu', 'sess-abc', '654321');
    expect(tokens.accessToken).toBe('acc-1');
    expect(tokens.refreshToken).toBe('ref-1');
    expect(client.send.mock.calls[1]?.[0]).toBeInstanceOf(RespondToAuthChallengeCommand);

    const refreshed = await svc.refreshSession('ref-1');
    expect(refreshed.accessToken).toBe('acc-2');
    expect(refreshed.expiresIn).toBe(1800);
  });

  it('provisions confirmed TPO/Recruiter staff user for Email OTP login and adds to Cognito group', async () => {
    const client = makeClient();
    client.send
      .mockResolvedValueOnce({ UserSub: 'staff-sub-1', UserConfirmed: false })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({});

    const svc = new CognitoAuthService('ap-south-1', 'pool-1', 'client-1', client as never);
    const created = await svc.adminCreateStaffUser('hr@acme.com', 'HR Lead', 'RECRUITER');
    expect(created).toEqual({ userSub: 'staff-sub-1' });
    expect(client.send.mock.calls[0]?.[0]).toBeInstanceOf(SignUpCommand);
    expect(client.send.mock.calls[1]?.[0]).toBeInstanceOf(AdminConfirmSignUpCommand);
    expect(client.send.mock.calls[2]?.[0]).toBeInstanceOf(AdminUpdateUserAttributesCommand);
    expect(client.send.mock.calls[3]?.[0]).toBeInstanceOf(AdminAddUserToGroupCommand);
  });

  it('maps Cognito errors safely without leaking enumeration details', async () => {
    const client = makeClient();
    const svc = new CognitoAuthService('ap-south-1', 'pool-1', 'client-1', client as never);

    client.send.mockRejectedValueOnce(makeCognitoErr('UsernameExistsException'));
    await expect(svc.signup('dup@campus.edu', 'Dup')).rejects.toThrow(ConflictError);

    client.send.mockRejectedValueOnce(makeCognitoErr('TooManyRequestsException'));
    await expect(svc.resendOtp('s@campus.edu')).rejects.toThrow(TooManyRequestsError);

    client.send.mockRejectedValueOnce(makeCognitoErr('CodeMismatchException'));
    await expect(svc.verifyEmailOtpLogin('s@campus.edu', 'sess', '000000')).rejects.toThrow(
      UnauthorizedError
    );

    client.send.mockRejectedValueOnce(makeCognitoErr('ExpiredCodeException'));
    await expect(svc.confirmOtp('s@campus.edu', '000000')).rejects.toThrow(UnauthorizedError);

    client.send.mockRejectedValueOnce(makeCognitoErr('UserNotFoundException'));
    await expect(svc.startEmailOtpLogin('unknown@campus.edu')).rejects.toThrow(UnauthorizedError);

    client.send.mockRejectedValueOnce(makeCognitoErr('UserNotConfirmedException'));
    await expect(svc.confirmOtp('u@campus.edu', '123456')).rejects.toThrow(BadRequestError);

    client.send.mockRejectedValueOnce(makeCognitoErr('InvalidParameterException'));
    await expect(svc.refreshSession('bad')).rejects.toThrow(BadRequestError);

    client.send.mockResolvedValueOnce({ UserConfirmed: false });
    await expect(svc.signup('x@campus.edu', 'X')).rejects.toThrow(BadRequestError);

    client.send.mockResolvedValueOnce({});
    await expect(svc.startEmailOtpLogin('x@campus.edu')).rejects.toThrow(UnauthorizedError);

    client.send.mockResolvedValueOnce({});
    await expect(svc.verifyEmailOtpLogin('x@campus.edu', 's', '123456')).rejects.toThrow(
      UnauthorizedError
    );

    client.send.mockResolvedValueOnce({});
    await expect(svc.refreshSession('ref')).rejects.toThrow(UnauthorizedError);

    client.send.mockResolvedValueOnce({ User: {} });
    await expect(svc.adminCreateStaffUser('t@c.edu', 'TPO', 'TPO')).rejects.toThrow(
      BadRequestError
    );

    client.send.mockRejectedValueOnce(new Error('Unexpected SDK failure'));
    await expect(svc.startEmailOtpLogin('x@campus.edu')).rejects.toThrow(UnauthorizedError);
  });
});
