import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ConfirmDialog, ErrorBanner, StatusPill } from '@/components/ui/primitives';
import { Providers } from '@/features/auth/AuthContext';
import LoginPage from '@/app/login/page';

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

  it('renders LoginPage Email OTP form and validates empty email submit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ authenticated: false, idToken: null })
      })
    );

    render(
      <Providers>
        <LoginPage />
      </Providers>
    );

    expect(screen.getByRole('heading', { name: 'Sign in to PlaceTrack' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send Email OTP' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
