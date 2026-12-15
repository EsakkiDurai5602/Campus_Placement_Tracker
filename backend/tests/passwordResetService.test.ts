import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SendEmailCommand } from '@aws-sdk/client-ses';
import type {
  PasswordResetRecord,
  PasswordResetStore
} from '../src/repositories/passwordResetRepository.js';
import { PasswordResetService } from '../src/services/passwordResetService.js';
import { UnauthorizedError } from '../src/shared/errors.js';

const EMAIL = 'student@example.edu';
const NOW = 1_800_000_000_000;

class InMemoryPasswordResetStore implements PasswordResetStore {
  record: PasswordResetRecord | null = null;

  async get(): Promise<PasswordResetRecord | null> {
    return this.record ? { ...this.record } : null;
  }

  async saveOtp(input: {
    emailHash: string;
    otpHash: string;
    now: number;
    expiresAt: number;
    cooldownBefore: number;
  }): Promise<void> {
    if (this.record && this.record.sentAt > input.cooldownBefore) {
      throw new Error('cooldown');
    }
    this.record = {
      otpHash: input.otpHash,
      deliveryMode: 'SES',
      status: 'PENDING',
      attempts: 0,
      sentAt: input.now,
      expiresAt: input.expiresAt,
      ttl: input.expiresAt
    };
  }

  async markCognitoDelivery(_emailHash: string, otpHash: string): Promise<void> {
    if (!this.record || this.record.status !== 'PENDING' || this.record.otpHash !== otpHash) {
      throw new Error('ConditionalCheckFailedException');
    }
    this.record.deliveryMode = 'COGNITO_FORGOT_PASSWORD';
    delete this.record.otpHash;
  }

  async incrementAttempts(_emailHash: string, now: number, maxAttempts: number): Promise<void> {
    if (
      !this.record ||
      this.record.status !== 'PENDING' ||
      this.record.expiresAt <= now ||
      this.record.attempts >= maxAttempts
    ) {
      throw new UnauthorizedError();
    }
    this.record.attempts += 1;
  }

  async markVerified(input: {
    emailHash: string;
    otpHash: string;
    resetTokenHash: string;
    now: number;
    resetExpiresAt: number;
    maxAttempts: number;
    cognitoFallback?: boolean;
    encryptedOtp?: string;
  }): Promise<void> {
    if (input.cognitoFallback) {
      if (
        !this.record ||
        this.record.status !== 'PENDING' ||
        this.record.deliveryMode !== 'COGNITO_FORGOT_PASSWORD' ||
        this.record.expiresAt <= input.now ||
        this.record.attempts >= input.maxAttempts
      ) {
        throw new UnauthorizedError();
      }
      this.record.status = 'VERIFIED';
      delete this.record.otpHash;
      this.record.resetTokenHash = input.resetTokenHash;
      this.record.resetExpiresAt = input.resetExpiresAt;
      this.record.encryptedOtp = input.encryptedOtp ?? '';
      this.record.ttl = input.resetExpiresAt;
      return;
    }
    if (
      !this.record ||
      this.record.status !== 'PENDING' ||
      this.record.otpHash !== input.otpHash ||
      this.record.expiresAt <= input.now ||
      this.record.attempts >= input.maxAttempts
    ) {
      throw new UnauthorizedError();
    }
    this.record.status = 'VERIFIED';
    delete this.record.otpHash;
    delete this.record.encryptedOtp;
    this.record.resetTokenHash = input.resetTokenHash;
    this.record.resetExpiresAt = input.resetExpiresAt;
    this.record.ttl = input.resetExpiresAt;
  }

  async claimReset(input: {
    emailHash: string;
    resetTokenHash: string;
    now: number;
  }): Promise<void> {
    if (
      !this.record ||
      this.record.status !== 'VERIFIED' ||
      this.record.resetTokenHash !== input.resetTokenHash ||
      (this.record.resetExpiresAt ?? 0) <= input.now
    ) {
      throw new UnauthorizedError();
    }
    this.record.status = 'CONSUMING';
  }

  async releaseReset(): Promise<void> {
    if (this.record?.status === 'CONSUMING') this.record.status = 'VERIFIED';
  }

  async deletePending(): Promise<void> {
    this.record = null;
  }

  async deleteConsumed(): Promise<void> {
    this.record = null;
  }
}

describe('PasswordResetService', () => {
  let store: InMemoryPasswordResetStore;
  let sendEmail: ReturnType<typeof vi.fn>;
  let setUserPassword: ReturnType<typeof vi.fn>;
  let userExists: boolean;
  let service: PasswordResetService;

  beforeEach(() => {
    store = new InMemoryPasswordResetStore();
    sendEmail = vi.fn().mockResolvedValue({});
    setUserPassword = vi.fn().mockResolvedValue({ updated: true });
    userExists = true;
    service = new PasswordResetService(
      store,
      {
        getUserByEmail: vi.fn(async () => (userExists ? ({ userId: 'student-1' } as never) : null))
      },
      { send: sendEmail } as never,
      'verified@example.edu',
      { setUserPassword } as never,
      'test-reset-secret-that-is-long-enough',
      () => NOW,
      () => '042731'
    );
  });

  it('requires OTP verification before setting a password and consumes the reset session once', async () => {
    expect(await service.requestCode(EMAIL)).toEqual({ sent: true });
    const sentCommand = sendEmail.mock.calls[0]?.[0] as SendEmailCommand;
    expect(sentCommand).toBeInstanceOf(SendEmailCommand);
    expect(sentCommand.input.Source).toBe('PlaceTrack Support <verified@example.edu>');
    expect(sentCommand.input.ReplyToAddresses).toEqual(['verified@example.edu']);
    expect(sentCommand.input.Message?.Subject?.Charset).toBe('UTF-8');
    expect(sentCommand.input.Message?.Body?.Text?.Charset).toBe('UTF-8');
    expect(sentCommand.input.Message?.Body?.Html?.Charset).toBe('UTF-8');
    expect(sentCommand.input.Message?.Body?.Text?.Data).toContain('042731');
    expect(sentCommand.input.Message?.Subject?.Data).toContain('PlaceTrack');
    expect(sentCommand.input.Message?.Body?.Text?.Data).toContain(
      'verify your email and continue'
    );
    expect(sentCommand.input.Message?.Body?.Text?.Data).toContain('expires in 10 minutes');
    expect(sentCommand.input.Message?.Body?.Html?.Data).toContain('042731');
    expect(store.record?.otpHash).not.toBe('042731');

    await expect(
      service.resetPassword({
        email: EMAIL,
        resetToken: 'unverified-token',
        newPassword: 'StrongPass123!'
      })
    ).rejects.toBeInstanceOf(UnauthorizedError);
    expect(setUserPassword).not.toHaveBeenCalled();

    const { resetToken } = await service.verifyCode(EMAIL, '042731');
    expect(resetToken).toHaveLength(43);
    expect(store.record?.otpHash).toBeUndefined();
    expect(await service.resetPassword({ email: EMAIL, resetToken, newPassword: 'StrongPass123!' })).toEqual({
      reset: true
    });
    expect(setUserPassword).toHaveBeenCalledWith(EMAIL, 'StrongPass123!');
    expect(store.record).toBeNull();
    await expect(
      service.resetPassword({ email: EMAIL, resetToken, newPassword: 'StrongPass123!' })
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('limits OTP attempts and does not send mail for unknown accounts', async () => {
    await service.requestCode(EMAIL);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(service.verifyCode(EMAIL, '111111')).rejects.toBeInstanceOf(UnauthorizedError);
    }
    await expect(service.verifyCode(EMAIL, '042731')).rejects.toBeInstanceOf(UnauthorizedError);
    expect(store.record?.attempts).toBe(5);

    userExists = false;
    expect(await service.requestCode('unknown@example.edu')).toEqual({ sent: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('releases the reset claim if Cognito fails, allowing a safe retry', async () => {
    await service.requestCode(EMAIL);
    const { resetToken } = await service.verifyCode(EMAIL, '042731');
    setUserPassword.mockRejectedValueOnce(new Error('Cognito unavailable'));

    await expect(
      service.resetPassword({ email: EMAIL, resetToken, newPassword: 'StrongPass123!' })
    ).rejects.toThrow('Cognito unavailable');
    expect(store.record?.status).toBe('VERIFIED');

    await expect(
      service.resetPassword({ email: EMAIL, resetToken, newPassword: 'StrongPass123!' })
    ).resolves.toEqual({ reset: true });
    expect(setUserPassword).toHaveBeenCalledTimes(2);
  });

  it('falls back to Cognito forgotPassword when SES Sandbox rejects unverified recipient', async () => {
    const sesErr = Object.assign(new Error('Email address is not verified.'), {
      name: 'MessageRejected'
    });
    sendEmail.mockRejectedValueOnce(sesErr);
    const forgotPassword = vi.fn().mockResolvedValue({ sent: true });
    const confirmForgotPassword = vi
      .fn()
      .mockResolvedValueOnce({ reset: true })
      .mockRejectedValueOnce(new UnauthorizedError('Invalid or expired OTP.'));

    const fallbackSvc = new PasswordResetService(
      store,
      {
        getUserByEmail: vi.fn(async () => ({ userId: 'student-1' } as never))
      },
      { send: sendEmail } as never,
      'verified@example.edu',
      { setUserPassword, forgotPassword, confirmForgotPassword } as never,
      'test-reset-secret-that-is-long-enough',
      () => NOW,
      () => '042731'
    );

    expect(await fallbackSvc.requestCode(EMAIL)).toEqual({ sent: true });
    expect(forgotPassword).toHaveBeenCalledWith(EMAIL);
    expect(store.record?.deliveryMode).toBe('COGNITO_FORGOT_PASSWORD');
    expect(store.record?.otpHash).toBeUndefined();

    const { resetToken } = await fallbackSvc.verifyCode(EMAIL, '654321');
    expect(store.record?.encryptedOtp).toBeDefined();
    expect(store.record?.encryptedOtp).not.toContain('654321');

    expect(
      await fallbackSvc.resetPassword({ email: EMAIL, resetToken, newPassword: 'StrongPass123!' })
    ).toEqual({ reset: true });
    expect(confirmForgotPassword).toHaveBeenCalledWith(EMAIL, '654321', 'StrongPass123!');
    expect(store.record).toBeNull();

    // Bad OTP during Cognito confirm clears consumed session cleanly
    store.record = null;
    sendEmail.mockRejectedValueOnce(sesErr);
    await fallbackSvc.requestCode(EMAIL);
    const badVerify = await fallbackSvc.verifyCode(EMAIL, '999999');
    await expect(
      fallbackSvc.resetPassword({
        email: EMAIL,
        resetToken: badVerify.resetToken,
        newPassword: 'StrongPass123!'
      })
    ).rejects.toBeInstanceOf(UnauthorizedError);
    expect(store.record).toBeNull();
  });
});
