import {
  AdminAddUserToGroupCommand,
  AdminConfirmSignUpCommand,
  AdminSetUserPasswordCommand,
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
  ConfirmForgotPasswordCommand,
  ConfirmSignUpCommand,
  ForgotPasswordCommand,
  InitiateAuthCommand,
  ResendConfirmationCodeCommand,
  RespondToAuthChallengeCommand,
  SignUpCommand
} from '@aws-sdk/client-cognito-identity-provider';
import {
  BadRequestError,
  ConflictError,
  TooManyRequestsError,
  UnauthorizedError
} from '../shared/errors.js';
import type { Role } from '../types/domain.js';

export interface AuthTokens {
  accessToken: string;
  idToken: string;
  refreshToken?: string;
  expiresIn: number;
}

export class CognitoAuthService {
  private readonly client: CognitoIdentityProviderClient;

  constructor(
    region: string,
    private readonly userPoolId: string,
    private readonly clientId: string,
    clientOverride?: CognitoIdentityProviderClient
  ) {
    this.client = clientOverride ?? new CognitoIdentityProviderClient({ region });
  }

  async signup(
    email: string,
    fullName: string,
    password?: string
  ): Promise<{ userSub: string; userConfirmed: boolean }> {
    try {
      const res = await this.client.send(
        new SignUpCommand({
          ClientId: this.clientId,
          Username: email,
          ...(password ? { Password: password } : {}),
          UserAttributes: [
            { Name: 'email', Value: email },
            { Name: 'name', Value: fullName }
          ]
        })
      );
      if (!res.UserSub) {
        throw new BadRequestError('Unable to complete signup.');
      }
      return {
        userSub: res.UserSub,
        userConfirmed: Boolean(res.UserConfirmed)
      };
    } catch (err) {
      throw this.mapCognitoError(err, 'signup');
    }
  }

  async confirmOtp(email: string, otp: string): Promise<{ confirmed: boolean }> {
    try {
      await this.client.send(
        new ConfirmSignUpCommand({
          ClientId: this.clientId,
          Username: email,
          ConfirmationCode: otp
        })
      );
      return { confirmed: true };
    } catch (err) {
      throw this.mapCognitoError(err, 'confirm');
    }
  }

  async resendOtp(email: string): Promise<{ sent: boolean }> {
    try {
      await this.client.send(
        new ResendConfirmationCodeCommand({
          ClientId: this.clientId,
          Username: email
        })
      );
      return { sent: true };
    } catch (err) {
      throw this.mapCognitoError(err, 'resend');
    }
  }

  async startEmailOtpLogin(email: string): Promise<{ challengeName: string; session: string }> {
    try {
      const res = await this.client.send(
        new InitiateAuthCommand({
          ClientId: this.clientId,
          AuthFlow: 'USER_AUTH',
          AuthParameters: {
            USERNAME: email,
            PREFERRED_CHALLENGE: 'EMAIL_OTP'
          }
        })
      );
      if (!res.Session || !res.ChallengeName) {
        throw new UnauthorizedError('Unable to initiate email OTP login.');
      }
      return {
        challengeName: res.ChallengeName,
        session: res.Session
      };
    } catch (err) {
      throw this.mapCognitoError(err, 'login');
    }
  }

  async verifyEmailOtpLogin(email: string, session: string, otp: string): Promise<AuthTokens> {
    try {
      const res = await this.client.send(
        new RespondToAuthChallengeCommand({
          ClientId: this.clientId,
          ChallengeName: 'EMAIL_OTP',
          Session: session,
          ChallengeResponses: {
            USERNAME: email,
            EMAIL_OTP_CODE: otp
          }
        })
      );
      const auth = res.AuthenticationResult;
      if (!auth?.AccessToken || !auth.IdToken) {
        throw new UnauthorizedError('Invalid or expired OTP.');
      }
      return {
        accessToken: auth.AccessToken,
        idToken: auth.IdToken,
        ...(auth.RefreshToken ? { refreshToken: auth.RefreshToken } : {}),
        expiresIn: auth.ExpiresIn ?? 3600
      };
    } catch (err) {
      throw this.mapCognitoError(err, 'login');
    }
  }

  async loginWithPassword(email: string, password: string): Promise<AuthTokens> {
    try {
      const res = await this.client.send(
        new InitiateAuthCommand({
          ClientId: this.clientId,
          AuthFlow: 'USER_PASSWORD_AUTH',
          AuthParameters: {
            USERNAME: email,
            PASSWORD: password
          }
        })
      );
      const auth = res.AuthenticationResult;
      if (!auth?.AccessToken || !auth.IdToken) {
        throw new UnauthorizedError('Invalid email or password.');
      }
      return {
        accessToken: auth.AccessToken,
        idToken: auth.IdToken,
        ...(auth.RefreshToken ? { refreshToken: auth.RefreshToken } : {}),
        expiresIn: auth.ExpiresIn ?? 3600
      };
    } catch (err) {
      throw this.mapCognitoError(err, 'login');
    }
  }

  async forgotPassword(email: string): Promise<{ sent: boolean }> {
    try {
      await this.client.send(
        new ForgotPasswordCommand({
          ClientId: this.clientId,
          Username: email
        })
      );
      return { sent: true };
    } catch (err) {
      throw this.mapCognitoError(err, 'resend');
    }
  }

  async confirmForgotPassword(
    email: string,
    otp: string,
    newPassword: string
  ): Promise<{ reset: boolean }> {
    try {
      await this.client.send(
        new ConfirmForgotPasswordCommand({
          ClientId: this.clientId,
          Username: email,
          ConfirmationCode: otp,
          Password: newPassword
        })
      );
      return { reset: true };
    } catch (err) {
      throw this.mapCognitoError(err, 'confirm');
    }
  }

  async setUserPassword(email: string, newPassword: string): Promise<{ updated: boolean }> {
    try {
      await this.client.send(
        new AdminSetUserPasswordCommand({
          UserPoolId: this.userPoolId,
          Username: email,
          Password: newPassword,
          Permanent: true
        })
      );
      return { updated: true };
    } catch (err) {
      throw this.mapCognitoError(err, 'provision');
    }
  }

  async refreshSession(refreshToken: string): Promise<AuthTokens> {
    try {
      const res = await this.client.send(
        new InitiateAuthCommand({
          ClientId: this.clientId,
          AuthFlow: 'REFRESH_TOKEN_AUTH',
          AuthParameters: {
            REFRESH_TOKEN: refreshToken
          }
        })
      );
      const auth = res.AuthenticationResult;
      if (!auth?.AccessToken || !auth.IdToken) {
        throw new UnauthorizedError('Invalid or expired refresh token.');
      }
      return {
        accessToken: auth.AccessToken,
        idToken: auth.IdToken,
        expiresIn: auth.ExpiresIn ?? 3600
      };
    } catch (err) {
      throw this.mapCognitoError(err, 'refresh');
    }
  }

  async adminCreateStaffUser(
    email: string,
    fullName: string,
    role: Extract<Role, 'TPO' | 'RECRUITER'>,
    password?: string
  ): Promise<{ userSub: string }> {
    try {
      const signUpRes = await this.client.send(
        new SignUpCommand({
          ClientId: this.clientId,
          Username: email,
          ...(password ? { Password: password } : {}),
          UserAttributes: [
            { Name: 'email', Value: email },
            { Name: 'name', Value: fullName }
          ]
        })
      );
      const userSub = signUpRes.UserSub;
      if (!userSub) {
        throw new BadRequestError('Cognito failed to return provisioned user identifier.');
      }

      if (!signUpRes.UserConfirmed) {
        await this.client.send(
          new AdminConfirmSignUpCommand({
            UserPoolId: this.userPoolId,
            Username: email
          })
        );
      }

      if (password) {
        await this.client.send(
          new AdminSetUserPasswordCommand({
            UserPoolId: this.userPoolId,
            Username: email,
            Password: password,
            Permanent: true
          })
        );
      }

      await this.client.send(
        new AdminUpdateUserAttributesCommand({
          UserPoolId: this.userPoolId,
          Username: email,
          UserAttributes: [{ Name: 'email_verified', Value: 'true' }]
        })
      );

      await this.client.send(
        new AdminAddUserToGroupCommand({
          UserPoolId: this.userPoolId,
          Username: email,
          GroupName: role
        })
      );

      return { userSub };
    } catch (err) {
      throw this.mapCognitoError(err, 'provision');
    }
  }

  private mapCognitoError(
    err: unknown,
    context: 'signup' | 'confirm' | 'resend' | 'login' | 'refresh' | 'provision'
  ): Error {
    const name = (err as { name?: string } | undefined)?.name ?? '';
    if (name === 'UsernameExistsException') {
      return new ConflictError('An account with this email already exists.');
    }
    if (name === 'TooManyRequestsException' || name === 'LimitExceededException') {
      return new TooManyRequestsError('Too many authentication attempts. Please wait and try again.');
    }
    if (name === 'CodeMismatchException' || name === 'ExpiredCodeException') {
      return new UnauthorizedError('Invalid or expired OTP.');
    }
    if (
      name === 'NotAuthorizedException' ||
      name === 'UserNotFoundException' ||
      name === 'UserNotConfirmedException'
    ) {
      return context === 'confirm'
        ? new BadRequestError('Invalid verification request.')
        : new UnauthorizedError('Invalid authentication credentials or unverified account.');
    }
    if (name === 'InvalidParameterException') {
      return new BadRequestError('Invalid authentication parameter.');
    }
    if (err instanceof Error && err.name.endsWith('Error') && 'statusCode' in err) {
      return err;
    }
    return new UnauthorizedError('Authentication failed.');
  }
}
