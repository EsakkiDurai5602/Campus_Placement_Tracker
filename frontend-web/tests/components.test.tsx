import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ConfirmDialog, ErrorBanner, StatusPill } from '@/components/ui/primitives';
import { FeedbackProvider } from '@/components/ui/Feedback';
import { Providers } from '@/features/auth/AuthContext';
import LoginPage from '@/app/login/page';
import ProfilePage from '@/app/profile/page';
import SignupPage from '@/app/signup/page';

describe('PlaceTrack Web UI Components', () => {
  it('renders StatusPill, ErrorBanner, and ConfirmDialog interactions', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <div>
        <StatusPill status="INTERVIEW_SCHEDULED" />
        <ErrorBanner message="Unauthorized access" />
        <ConfirmDialog
          open={true}
          title="Close Drive?"
          description="Confirm closing."
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      </div>
    );

    expect(screen.getByText('INTERVIEW SCHEDULED')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Unauthorized access');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders password login by default and validates the Email OTP form', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ authenticated: false, idToken: null })
      })
    );

    render(
      <Providers>
        <FeedbackProvider>
          <LoginPage />
        </FeedbackProvider>
      </Providers>
    );

    expect(screen.getByRole('heading', { name: 'Sign in to PlaceTrack' })).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Email OTP Login' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send Email OTP' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('verifies a password reset OTP before showing and submitting strong password fields', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      let payload: unknown;
      if (url === '/api/auth/session') {
        payload = { authenticated: false, idToken: null };
      } else if (url.endsWith('/auth/password/verify-otp')) {
        payload = { success: true, data: { resetToken: 'verified-reset-token-12345678901234567890' } };
      } else if (url.endsWith('/auth/password/reset')) {
        payload = { success: true, data: { reset: true } };
      } else {
        payload = { success: true, data: { sent: true } };
      }
      return { ok: true, json: async () => payload } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <Providers>
        <FeedbackProvider>
          <LoginPage />
        </FeedbackProvider>
      </Providers>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Forgot password?' }));
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'student@example.edu' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset OTP' }));

    const resetOtp = await screen.findByLabelText('Reset OTP');
    fireEvent.change(resetOtp, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify OTP' }));
    const newPassword = await screen.findByLabelText('New password');
    expect(screen.getByLabelText('Confirm new password')).toBeInTheDocument();

    fireEvent.change(newPassword, { target: { value: 'StrongPass123!' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'DifferentPass123!' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/password/reset'))).toBe(
      false
    );

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'StrongPass123!' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
    expect(
      await screen.findByText('Password updated! Sign in with your new password.')
    ).toBeInTheDocument();
    const resetRequest = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/auth/password/reset')
    );
    expect(JSON.parse(String(resetRequest?.[1]?.body))).toEqual({
      email: 'student@example.edu',
      resetToken: 'verified-reset-token-12345678901234567890',
      newPassword: 'StrongPass123!'
    });
    vi.unstubAllGlobals();
  });

  it('requires email OTP verification before changing a password from the signed-in profile', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      let payload: unknown;
      if (url === '/api/auth/session') {
        payload = { authenticated: true, idToken: 'signed-in-token' };
      } else if (url.endsWith('/auth/me')) {
        payload = {
          success: true,
          data: {
            userId: 'student-1',
            email: 'student@example.edu',
            fullName: 'Student One',
            role: 'STUDENT',
            status: 'ACTIVE',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z'
          }
        };
      } else if (url.endsWith('/auth/password/verify-otp')) {
        payload = { success: true, data: { resetToken: 'verified-reset-token-12345678901234567890' } };
      } else {
        payload = { success: true, data: { sent: true } };
      }
      return { ok: true, json: async () => payload } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <Providers>
        <FeedbackProvider>
          <ProfilePage />
        </FeedbackProvider>
      </Providers>
    );

    const sendCodeButton = await screen.findByRole('button', {
      name: 'Send verification code to student@example.edu'
    });
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
    fireEvent.click(sendCodeButton);

    const otpInput = await screen.findByLabelText('Email verification code');
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
    fireEvent.change(otpInput, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));

    const newPassword = await screen.findByLabelText('New password');
    fireEvent.change(newPassword, { target: { value: 'StrongPass123!' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'DifferentPass123!' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Password' }));
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/password/set'))).toBe(
      false
    );

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'StrongPass123!' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Password' }));
    expect(
      await screen.findByText('Password updated after email verification. Sign in with your new password.')
    ).toBeInTheDocument();

    const setPasswordRequest = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/auth/password/set')
    );
    expect(JSON.parse(String(setPasswordRequest?.[1]?.body))).toEqual({
      resetToken: 'verified-reset-token-12345678901234567890',
      newPassword: 'StrongPass123!'
    });
    vi.unstubAllGlobals();
  });

  it('clears the OTP input when SignupPage transitions from form to OTP step', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, data: { userConfirmed: false } })
      })
    );

    render(
      <Providers>
        <FeedbackProvider>
          <SignupPage />
        </FeedbackProvider>
      </Providers>
    );

    fireEvent.input(screen.getByLabelText('Full Name'), { target: { value: 'Esakki Durai' } });
    fireEvent.input(screen.getByLabelText('Email'), {
      target: { value: 'esakkidurai5600@gmail.com' }
    });
    fireEvent.input(screen.getByLabelText('Password (8+ chars, uppercase, lowercase, number)'), {
      target: { value: 'ValidPass123' }
    });
    fireEvent.input(screen.getByLabelText('Dept'), { target: { value: 'CSE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Register & Send OTP' }));

    const otpInput = (await screen.findByLabelText('Email Verification OTP')) as HTMLInputElement;
    expect(otpInput.value).toBe('');
    vi.unstubAllGlobals();
  });

  it('prevents logged-in users from seeing or using the LoginPage form', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        if (url === '/api/auth/session') {
          return { ok: true, json: async () => ({ authenticated: true, idToken: 'tok-123' }) };
        }
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: { userId: 'u-1', email: 's@test.edu', fullName: 'Active Student', role: 'STUDENT', status: 'ACTIVE' }
          })
        };
      })
    );

    render(
      <Providers>
        <FeedbackProvider>
          <LoginPage />
        </FeedbackProvider>
      </Providers>
    );

    expect(await screen.findByText(/Already signed in as/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send Email OTP' })).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
