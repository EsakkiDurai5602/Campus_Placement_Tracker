'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { loginEmailSchema, otpFormSchema } from '@/lib/validation/forms';
import { getDashboardPathForRole, useAuth } from '@/features/auth/AuthContext';
import { Button, Card, ErrorBanner } from '@/components/ui/primitives';
import { useFeedback } from '@/components/ui/Feedback';

export default function LoginPage() {
  const router = useRouter();
  const { user, setSessionTokens } = useAuth();
  const { showFeedback } = useFeedback();
  const [step, setStep] = useState<'EMAIL' | 'OTP'>('EMAIL');
  const [email, setEmail] = useState('');
  const [session, setSession] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      router.replace(getDashboardPathForRole(user.role));
    }
  }, [user, router]);

  const emailForm = useForm({ resolver: zodResolver(loginEmailSchema) });
  const otpForm = useForm({ resolver: zodResolver(otpFormSchema) });

  if (user) {
    return (
      <div className="mx-auto max-w-md py-10">
        <Card>
          <p className="text-sm font-medium text-slate-700">
            Already signed in as <strong>{user.fullName}</strong>. Redirecting to your dashboard...
          </p>
        </Card>
      </div>
    );
  }

  const onStartLogin = emailForm.handleSubmit(async (values) => {
    setError(null);
    try {
      const res = await apiRequest<{ challengeName: string; session: string }>('/auth/login/start', {
        method: 'POST',
        body: { email: values.email }
      });
      setEmail(values.email);
      setSession(res.data.session);
      otpForm.reset({ otp: '' });
      setStep('OTP');
      showFeedback({ type: 'info', message: `OTP sent to ${values.email}.` });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to send OTP.');
    }
  });

  const onVerifyOtp = otpForm.handleSubmit(async (values) => {
    setError(null);
    try {
      const res = await apiRequest<{
        idToken: string;
        refreshToken?: string;
        expiresIn: number;
      }>('/auth/login/verify', {
        method: 'POST',
        body: { email, session, otp: values.otp }
      });
      await setSessionTokens(res.data);
      const me = await apiRequest<{ role: 'TPO' | 'RECRUITER' | 'STUDENT' }>('/auth/me', {
        token: res.data.idToken
      });
      showFeedback({ type: 'success', message: 'Signed in successfully.' });
      router.replace(getDashboardPathForRole(me.data.role));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Invalid or expired OTP.');
    }
  });

  return (
    <div className="mx-auto max-w-md py-10">
      <Card>
        <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
          {step === 'EMAIL' ? (
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          ) : (
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <h1 className="text-xl font-bold text-slate-900">Sign in to PlaceTrack</h1>
        <p className="mt-1 text-sm text-slate-600">
          Passwordless Amazon Cognito Email OTP login for Students, Recruiters, and TPO.
        </p>

        {error && <div className="mt-4"><ErrorBanner message={error} /></div>}

        {step === 'EMAIL' ? (
          <form key="login-email-form" onSubmit={onStartLogin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-slate-700">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                {...emailForm.register('email')}
              />
              {emailForm.formState.errors.email && (
                <p className="mt-1 text-xs text-rose-600">{emailForm.formState.errors.email.message}</p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={emailForm.formState.isSubmitting}>
              <Mail className="h-4 w-4" aria-hidden="true" />
              {emailForm.formState.isSubmitting ? 'Sending OTP...' : 'Send Email OTP'}
            </Button>
          </form>
        ) : (
          <form key="login-otp-form" onSubmit={onVerifyOtp} className="mt-5 space-y-4">
            <p className="text-xs text-slate-600">
              Enter the 6–8 digit OTP sent to <strong>{email}</strong>.
            </p>
            <div>
              <label htmlFor="login-otp" className="block text-sm font-medium text-slate-700">
                One-time password
              </label>
              <input
                key="login-otp"
                id="login-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tracking-widest focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                {...otpForm.register('otp')}
              />
              {otpForm.formState.errors.otp && (
                <p className="mt-1 text-xs text-rose-600">{otpForm.formState.errors.otp.message}</p>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setStep('EMAIL')}>
                Back
              </Button>
              <Button type="submit" className="flex-1" disabled={otpForm.formState.isSubmitting}>
                {otpForm.formState.isSubmitting ? 'Verifying...' : 'Verify & Sign In'}
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
