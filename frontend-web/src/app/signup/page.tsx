'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Send, UserPlus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { getDashboardPathForRole, useOptionalAuth } from '@/features/auth/AuthContext';
import { otpFormSchema, signupFormSchema } from '@/lib/validation/forms';
import { Button, Card, ErrorBanner } from '@/components/ui/primitives';
import { useFeedback } from '@/components/ui/Feedback';

export default function SignupPage() {
  const router = useRouter();
  const auth = useOptionalAuth();
  const { showFeedback } = useFeedback();
  const [step, setStep] = useState<'FORM' | 'OTP'>('FORM');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (auth?.user) {
      router.replace(getDashboardPathForRole(auth.user.role));
    }
  }, [auth?.user, router]);

  const form = useForm({
    resolver: zodResolver(signupFormSchema),
    defaultValues: { graduationYear: 2027, cgpa: 8.0 }
  });
  const otpForm = useForm({ resolver: zodResolver(otpFormSchema) });

  if (auth?.user) {
    return (
      <div className="mx-auto max-w-md py-10">
        <Card>
          <p className="text-sm font-medium text-slate-700">
            Already signed in as <strong>{auth.user.fullName}</strong>. Redirecting to your dashboard...
          </p>
        </Card>
      </div>
    );
  }

  const onSignup = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await apiRequest('/auth/signup', { method: 'POST', body: values });
      setEmail(values.email);
      otpForm.reset({ otp: '' });
      setStep('OTP');
      setInfo('Verification OTP sent to your email.');
      showFeedback({ type: 'info', message: `Verification OTP sent to ${values.email}.` });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Signup failed.');
    }
  });

  const onConfirm = otpForm.handleSubmit(async (values) => {
    setError(null);
    try {
      await apiRequest('/auth/confirm-otp', {
        method: 'POST',
        body: { email, otp: values.otp }
      });
      showFeedback({ type: 'success', message: 'Email verified! You can now sign in.' });
      router.push('/login');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Invalid or expired OTP.');
    }
  });

  const handleResend = async () => {
    setError(null);
    try {
      await apiRequest('/auth/resend-otp', { method: 'POST', body: { email } });
      setInfo('A new verification OTP has been sent.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not resend OTP.');
    }
  };

  return (
    <div className="mx-auto max-w-md py-10">
      <Card>
        <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
          {step === 'FORM' ? (
            <UserPlus className="h-5 w-5" aria-hidden="true" />
          ) : (
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <h1 className="text-xl font-bold text-slate-900">Student Registration</h1>
        <p className="mt-1 text-sm text-slate-600">
          Public registration creates a Student account verified via email OTP.
        </p>

        {error && <div className="mt-4"><ErrorBanner message={error} /></div>}
        {info && (
          <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{info}</p>
        )}

        {step === 'FORM' ? (
          <form key="signup-form" onSubmit={onSignup} className="mt-5 space-y-4">
            <div>
              <label htmlFor="su-name" className="block text-sm font-medium text-slate-700">Full Name</label>
              <input id="su-name" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('fullName')} />
              {form.formState.errors.fullName && <p className="mt-1 text-xs text-rose-600">{form.formState.errors.fullName.message}</p>}
            </div>
            <div>
              <label htmlFor="su-email" className="block text-sm font-medium text-slate-700">Email</label>
              <input id="su-email" type="email" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('email')} />
              {form.formState.errors.email && <p className="mt-1 text-xs text-rose-600">{form.formState.errors.email.message}</p>}
            </div>
            <div>
              <label htmlFor="su-password" className="block text-sm font-medium text-slate-700">
                Password (8+ chars, uppercase, lowercase, number)
              </label>
              <input
                id="su-password"
                type="password"
                autoComplete="new-password"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                {...form.register('password')}
              />
              {form.formState.errors.password && (
                <p className="mt-1 text-xs text-rose-600">{form.formState.errors.password.message}</p>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="su-dept" className="block text-sm font-medium text-slate-700">Dept</label>
                <input id="su-dept" placeholder="CSE" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('department')} />
              </div>
              <div>
                <label htmlFor="su-year" className="block text-sm font-medium text-slate-700">Grad Year</label>
                <input id="su-year" type="number" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('graduationYear')} />
              </div>
              <div>
                <label htmlFor="su-cgpa" className="block text-sm font-medium text-slate-700">CGPA</label>
                <input id="su-cgpa" type="number" step="0.01" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('cgpa')} />
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
              <Send className="h-4 w-4" aria-hidden="true" />
              {form.formState.isSubmitting ? 'Creating account...' : 'Register & Send OTP'}
            </Button>
          </form>
        ) : (
          <form key="signup-otp-form" onSubmit={onConfirm} className="mt-5 space-y-4">
            <div>
              <label htmlFor="su-otp" className="block text-sm font-medium text-slate-700">Email Verification OTP</label>
              <input key="su-otp" id="su-otp" inputMode="numeric" autoComplete="one-time-code" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...otpForm.register('otp')} />
              {otpForm.formState.errors.otp && <p className="mt-1 text-xs text-rose-600">{otpForm.formState.errors.otp.message}</p>}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={handleResend}>Resend OTP</Button>
              <Button type="submit" className="flex-1" disabled={otpForm.formState.isSubmitting}>Confirm Email</Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
