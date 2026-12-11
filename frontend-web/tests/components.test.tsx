import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ConfirmDialog, ErrorBanner, StatusPill } from '@/components/ui/primitives';
import { FeedbackProvider } from '@/components/ui/Feedback';
import { Providers } from '@/features/auth/AuthContext';
import LoginPage from '@/app/login/page';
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
