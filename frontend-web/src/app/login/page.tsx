'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import {
  loginEmailSchema,
  loginPasswordSchema,
  otpFormSchema,
  passwordResetFormSchema
} from '@/lib/validation/forms';
import { getDashboardPathForRole, useAuth } from '@/features/auth/AuthContext';
import { Button, Card, ErrorBanner } from '@/components/ui/primitives';
import { useFeedback } from '@/components/ui/Feedback';

type LoginMethod = 'PASSWORD' | 'OTP';

export default function LoginPage() {
  const router = useRouter();
  const { user, setSessionTokens } = useAuth();
  const { showFeedback } = useFeedback();

  const [method, setMethod] = useState<LoginMethod>('PASSWORD');
  const [step, setStep] = useState<'EMAIL' | 'OTP'>('EMAIL');
  const [showPwd, setShowPwd] = useState(false);
  const [forgotMode, setForgotMode] = useState<'NONE' | 'REQUEST' | 'VERIFY_OTP' | 'SET_PASSWORD'>(
    'NONE'
  );
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotResetToken, setForgotResetToken] = useState('');
  const [forgotNewPwd, setForgotNewPwd] = useState('');
  const [forgotConfirmPwd, setForgotConfirmPwd] = useState('');

  const [email, setEmail] = useState('');
  const [session, setSession] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) {
      router.replace(getDashboardPathForRole(user.role));
    }
  }, [user, router]);

  const passwordForm = useForm({ resolver: zodResolver(loginPasswordSchema) });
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

  const completeLogin = async (tokens: { idToken: string; refreshToken?: string; expiresIn: number }) => {
    await setSessionTokens(tokens);
    const me = await apiRequest<{ role: 'TPO' | 'RECRUITER' | 'STUDENT' }>('/auth/me', {
      token: tokens.idToken
    });
    showFeedback({ type: 'success', message: 'Signed in successfully.' });
    router.replace(getDashboardPathForRole(me.data.role));
  };

  const onPasswordLogin = passwordForm.handleSubmit(async (values) => {
    setError(null);
    try {
      const res = await apiRequest<{ idToken: string; refreshToken?: string; expiresIn: number }>(
        '/auth/login/password',
        {
          method: 'POST',
          body: { email: values.email, password: values.password }
        }
      );
      await completeLogin(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Invalid email or password.');
    }
  });

  const onStartOtpLogin = emailForm.handleSubmit(async (values) => {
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
      const res = await apiRequest<{ idToken: string; refreshToken?: string; expiresIn: number }>(
        '/auth/login/verify',
        {
          method: 'POST',
          body: { email, session, otp: values.otp }
        }
      );
      await completeLogin(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Invalid or expired OTP.');
    }
  });

  const closeForgotFlow = () => {
    setForgotMode('NONE');
    setForgotOtp('');
    setForgotResetToken('');
    setForgotNewPwd('');
    setForgotConfirmPwd('');
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiRequest('/auth/password/forgot', {
        method: 'POST',
        body: { email: forgotEmail.trim() }
      });
      setForgotMode('VERIFY_OTP');
      showFeedback({
        type: 'info',
        message: `If an account exists for ${forgotEmail.trim()}, a reset code is on its way.`
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to start password reset.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const response = await apiRequest<{ resetToken: string }>('/auth/password/verify-otp', {
        method: 'POST',
        body: {
          email: forgotEmail.trim(),
          otp: forgotOtp.trim()
        }
      });
      setForgotResetToken(response.data.resetToken);
      setForgotMode('SET_PASSWORD');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Invalid or expired reset OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedPasswords = passwordResetFormSchema.safeParse({
      newPassword: forgotNewPwd,
      confirmPassword: forgotConfirmPwd
    });
    if (!parsedPasswords.success) {
      setError(parsedPasswords.error.issues[0]?.message ?? 'Invalid password.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/auth/password/reset', {
        method: 'POST',
        body: {
          email: forgotEmail.trim(),
          resetToken: forgotResetToken,
          newPassword: parsedPasswords.data.newPassword
        }
      });
      setForgotMode('NONE');
      setForgotOtp('');
      setForgotNewPwd('');
      setForgotConfirmPwd('');
      setForgotResetToken('');
      passwordForm.setValue('email', forgotEmail.trim());
      showFeedback({ type: 'success', message: 'Password updated! Sign in with your new password.' });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to reset password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-10">
      <Card>
        <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
          {method === 'PASSWORD' ? (
            <Lock className="h-5 w-5" aria-hidden="true" />
          ) : step === 'EMAIL' ? (
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          ) : (
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <h1 className="text-xl font-bold text-slate-900">Sign in to PlaceTrack</h1>
        <p className="mt-1 text-sm text-slate-600">
          Sign in with your Password or Amazon Cognito Email OTP (Students, Recruiters &amp; TPO).
        </p>

        {forgotMode === 'NONE' && (
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMethod('PASSWORD');
                setError(null);
              }}
              className={`rounded-lg py-2 transition ${
                method === 'PASSWORD'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Password Login
            </button>
            <button
              type="button"
              onClick={() => {
                setMethod('OTP');
                setError(null);
              }}
              className={`rounded-lg py-2 transition ${
                method === 'OTP'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Email OTP Login
            </button>
          </div>
        )}

        {error && (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        )}

        {forgotMode !== 'NONE' ? (
          forgotMode === 'REQUEST' ? (
            <form onSubmit={(e) => void handleRequestReset(e)} className="mt-5 space-y-4">
              <p className="text-xs text-slate-600">
                Enter your account email to receive a password reset OTP.
              </p>
              <div>
                <label htmlFor="fp-email" className="block text-sm font-medium text-slate-700">
                  Email address
                </label>
                <input
                  id="fp-email"
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={closeForgotFlow}>
                  Back
                </Button>
                <Button type="submit" className="flex-1" disabled={busy}>
                  {busy ? 'Sending...' : 'Send Reset OTP'}
                </Button>
              </div>
            </form>
          ) : forgotMode === 'VERIFY_OTP' ? (
            <form onSubmit={(e) => void handleVerifyResetOtp(e)} className="mt-5 space-y-4">
              <p className="text-xs text-slate-600">
                Enter the reset code sent to <strong>{forgotEmail.trim()}</strong> to continue.
              </p>
              <div>
                <label htmlFor="fp-otp" className="block text-sm font-medium text-slate-700">
                  Reset OTP
                </label>
                <input
                  id="fp-otp"
                  required
                  value={forgotOtp}
                  onChange={(e) => setForgotOtp(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={() => setForgotMode('REQUEST')}>
                  Back
                </Button>
                <Button type="submit" className="flex-1" disabled={busy}>
                  {busy ? 'Verifying...' : 'Verify OTP'}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleConfirmReset(e)} className="mt-5 space-y-4">
              <p className="text-xs text-slate-600">
                Choose a strong password with uppercase and lowercase letters, a number, and a
                special character.
              </p>
              <div>
                <label htmlFor="fp-new" className="block text-sm font-medium text-slate-700">
                  New password
                </label>
                <input
                  id="fp-new"
                  type="password"
                  required
                  value={forgotNewPwd}
                  onChange={(e) => setForgotNewPwd(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="fp-confirm" className="block text-sm font-medium text-slate-700">
                  Confirm new password
                </label>
                <input
                  id="fp-confirm"
                  type="password"
                  required
                  value={forgotConfirmPwd}
                  onChange={(e) => setForgotConfirmPwd(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={closeForgotFlow}>
                  Cancel
                </Button>
                <Button type="submit" className="flex-1" disabled={busy}>
                  {busy ? 'Resetting...' : 'Reset Password'}
                </Button>
              </div>
            </form>
          )
        ) : method === 'PASSWORD' ? (
          <form key="login-password-form" onSubmit={onPasswordLogin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="pwd-email" className="block text-sm font-medium text-slate-700">
                Email address
              </label>
              <input
                id="pwd-email"
                type="email"
                autoComplete="email"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                {...passwordForm.register('email')}
              />
              {passwordForm.formState.errors.email && (
                <p className="mt-1 text-xs text-rose-600">{passwordForm.formState.errors.email.message}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="pwd-input" className="block text-sm font-medium text-slate-700">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setForgotMode('REQUEST');
                    setError(null);
                  }}
                  className="text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative mt-1">
                <input
                  id="pwd-input"
                  type={showPwd ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-10 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  {...passwordForm.register('password')}
                />
                <button
                  type="button"
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute inset-y-0 right-2.5 flex items-center text-slate-500 hover:text-slate-700"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {passwordForm.formState.errors.password && (
                <p className="mt-1 text-xs text-rose-600">
                  {passwordForm.formState.errors.password.message}
                </p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={passwordForm.formState.isSubmitting}>
              <Lock className="h-4 w-4" aria-hidden="true" />
              {passwordForm.formState.isSubmitting ? 'Signing in...' : 'Sign In with Password'}
            </Button>
          </form>
        ) : step === 'EMAIL' ? (
          <form key="login-email-form" onSubmit={onStartOtpLogin} className="mt-5 space-y-4">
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

        <p className="mt-5 text-center text-xs text-slate-600">
          New student?{' '}
          <Link href="/signup" className="font-semibold text-indigo-600 hover:underline">
            Create an account
          </Link>
        </p>
      </Card>
    </div>
  );
}
