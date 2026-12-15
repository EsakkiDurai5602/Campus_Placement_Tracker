import { randomBytes, randomInt, createHmac, timingSafeEqual } from 'node:crypto';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import type { UserRepository } from '../repositories/userRepository.js';
import type { CognitoAuthService } from './cognitoAuthService.js';
import type { PasswordResetStore } from '../repositories/passwordResetRepository.js';
import { AppError, TooManyRequestsError, UnauthorizedError } from '../shared/errors.js';
import { extractEmailAddress, formatSenderAddress } from '../shared/email.js';

const OTP_LIFETIME_SECONDS = 10 * 60;
const RESET_SESSION_LIFETIME_SECONDS = 10 * 60;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;

function matchesHash(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual, 'hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

export class PasswordResetService {
  constructor(
    private readonly resetStore: PasswordResetStore,
    private readonly userRepo: Pick<UserRepository, 'getUserByEmail'>,
    private readonly sesClient: Pick<SESClient, 'send'> | null,
    private readonly senderEmail: string,
    private readonly cognitoAuthService: Pick<CognitoAuthService, 'setUserPassword'>,
    private readonly hmacSecret: string,
    private readonly now: () => number = () => Date.now(),
    private readonly generateOtp: () => string = () => String(randomInt(0, 1_000_000)).padStart(6, '0')
  ) {}

  async requestCode(email: string): Promise<{ sent: boolean }> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!this.sesClient || !this.senderEmail) {
      throw new AppError('RESET_EMAIL_UNAVAILABLE', 'Password reset email is not configured.', 503);
    }
    const user = await this.userRepo.getUserByEmail(normalizedEmail);
    if (!user) {
      return { sent: true };
    }

    const nowSeconds = Math.floor(this.now() / 1000);
    const emailHash = this.hash('email', normalizedEmail);
    const otp = this.generateOtp();
    const otpHash = this.hash('otp', normalizedEmail, otp);
    const expiresAt = nowSeconds + OTP_LIFETIME_SECONDS;

    try {
      await this.resetStore.saveOtp({
        emailHash,
        otpHash,
        now: nowSeconds,
        expiresAt,
        cooldownBefore: nowSeconds - RESEND_COOLDOWN_SECONDS
      });
    } catch (error) {
      if (error instanceof TooManyRequestsError) {
        return { sent: true };
      }
      throw error;
    }

    try {
      const textBody = [
        'Hello,',
        '',
        'We received a request to reset the password for your PlaceTrack account.',
        '',
        `Your email verification code is: ${otp}`,
        '',
        'Enter this code on the PlaceTrack password reset screen to verify your email and continue.',
        'This code expires in 10 minutes and can only be used once.',
        '',
        'For your security, never share this code with anyone. PlaceTrack staff will never ask you for it.',
        '',
        'If you did not request a password reset, ignore this email. Your password has not been changed.',
        '',
        'Regards,',
        'PlaceTrack Support'
      ].join('\n');
      const htmlBody = [
        '<!doctype html>',
        '<html lang="en">',
        '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>',
        '<body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">',
        '<div style="max-width:560px;margin:32px auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">',
        '<h1 style="margin:0 0 16px;font-size:22px;color:#4338ca;">PlaceTrack</h1>',
        '<h2 style="margin:0 0 12px;font-size:18px;">Password reset email verification</h2>',
        '<p style="font-size:15px;line-height:1.6;">We received a request to reset the password for your PlaceTrack account. Enter this code on the password reset screen to verify your email and continue:</p>',
        `<p style="margin:24px 0;padding:16px;text-align:center;background:#eef2ff;border-radius:8px;font-size:28px;font-weight:700;letter-spacing:6px;color:#312e81;">${otp}</p>`,
        '<p style="font-size:14px;line-height:1.6;"><strong>This code expires in 10 minutes and can only be used once.</strong> Never share it with anyone. PlaceTrack staff will never ask you for this code.</p>',
        '<p style="font-size:14px;line-height:1.6;">If you did not request a password reset, you can ignore this email. Your password has not been changed.</p>',
        '<p style="margin:24px 0 0;font-size:14px;line-height:1.6;">Regards,<br><strong>PlaceTrack Support</strong></p>',
        '</div>',
        '</body>',
        '</html>'
      ].join('');
      const replyTo = extractEmailAddress(this.senderEmail);
      await this.sesClient.send(
        new SendEmailCommand({
          Source: formatSenderAddress(this.senderEmail, 'PlaceTrack Support'),
          Destination: { ToAddresses: [normalizedEmail] },
          ...(replyTo ? { ReplyToAddresses: [replyTo] } : {}),
          Message: {
            Subject: {
              Data: 'Your PlaceTrack password reset verification code',
              Charset: 'UTF-8'
            },
            Body: {
              Text: { Data: textBody, Charset: 'UTF-8' },
              Html: { Data: htmlBody, Charset: 'UTF-8' }
            }
          }
        })
      );
    } catch (error) {
      try {
        await this.resetStore.deletePending(emailHash, otpHash);
      } catch (cleanupError) {
        console.error('password.reset.otp_cleanup_failed', {
          errorName: cleanupError instanceof Error ? cleanupError.name : 'UnknownError'
        });
      }
      console.error('password.reset.email_delivery_failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError'
      });
      throw new AppError(
        'RESET_EMAIL_FAILED',
        'Unable to send a password reset code. Please try again later.',
        503
      );
    }

    return { sent: true };
  }

  async verifyCode(email: string, otp: string): Promise<{ resetToken: string }> {
    const normalizedEmail = email.trim().toLowerCase();
    const emailHash = this.hash('email', normalizedEmail);
    const record = await this.resetStore.get(emailHash);
    const nowSeconds = Math.floor(this.now() / 1000);

    if (
      !record ||
      record.status !== 'PENDING' ||
      !record.otpHash ||
      record.expiresAt <= nowSeconds ||
      record.attempts >= MAX_OTP_ATTEMPTS
    ) {
      throw new UnauthorizedError('Invalid or expired reset code.');
    }

    const otpHash = this.hash('otp', normalizedEmail, otp.trim());
    if (!matchesHash(otpHash, record.otpHash)) {
      await this.resetStore.incrementAttempts(emailHash, nowSeconds, MAX_OTP_ATTEMPTS);
      throw new UnauthorizedError('Invalid or expired reset code.');
    }

    const resetToken = randomBytes(32).toString('base64url');
    const resetTokenHash = this.hash('reset-token', normalizedEmail, resetToken);
    const resetExpiresAt = nowSeconds + RESET_SESSION_LIFETIME_SECONDS;
    await this.resetStore.markVerified({
      emailHash,
      otpHash: record.otpHash,
      resetTokenHash,
      now: nowSeconds,
      resetExpiresAt,
      maxAttempts: MAX_OTP_ATTEMPTS
    });

    return { resetToken };
  }

  async resetPassword(input: {
    email: string;
    resetToken: string;
    newPassword: string;
  }): Promise<{ reset: boolean }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const emailHash = this.hash('email', normalizedEmail);
    const resetTokenHash = this.hash('reset-token', normalizedEmail, input.resetToken);
    const record = await this.resetStore.get(emailHash);
    const nowSeconds = Math.floor(this.now() / 1000);

    if (
      !record ||
      record.status !== 'VERIFIED' ||
      !record.resetTokenHash ||
      record.resetExpiresAt === undefined ||
      record.resetExpiresAt <= nowSeconds ||
      !matchesHash(resetTokenHash, record.resetTokenHash)
    ) {
      throw new UnauthorizedError('Invalid or expired password reset session.');
    }

    await this.resetStore.claimReset({ emailHash, resetTokenHash, now: nowSeconds });
    try {
      await this.cognitoAuthService.setUserPassword(normalizedEmail, input.newPassword);
    } catch (error) {
      try {
        await this.resetStore.releaseReset(emailHash, resetTokenHash, Math.floor(this.now() / 1000));
      } catch (releaseError) {
        console.error('password.reset.claim_release_failed', {
          errorName: releaseError instanceof Error ? releaseError.name : 'UnknownError'
        });
      }
      throw error;
    }

    try {
      await this.resetStore.deleteConsumed(emailHash, resetTokenHash);
    } catch (error) {
      console.error('password.reset.consumed_record_cleanup_failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError'
      });
    }

    return { reset: true };
  }

  private hash(purpose: string, email: string, value?: string): string {
    return createHmac('sha256', this.hmacSecret)
      .update(`${purpose}\u0000${email}\u0000${value ?? ''}`)
      .digest('hex');
  }
}
