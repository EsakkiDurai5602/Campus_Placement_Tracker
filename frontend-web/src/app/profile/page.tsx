'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import { Briefcase, Lock, Mail, Save, ShieldCheck, User as UserIcon, Users } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { Button, Card, ErrorBanner } from '@/components/ui/primitives';
import { passwordResetFormSchema } from '@/lib/validation/forms';
import type { UserProfile } from '@/types/api';

type PasswordChangeStep = 'REQUEST_OTP' | 'VERIFY_OTP' | 'SET_PASSWORD';

export default function ProfilePage() {
  const { user, idToken, refreshProfile } = useAuth();
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('');
  const [cgpa, setCgpa] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [passwordStep, setPasswordStep] = useState<PasswordChangeStep>('REQUEST_OTP');
  const [passwordOtp, setPasswordOtp] = useState('');
  const [passwordResetToken, setPasswordResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName);
    setDepartment(user.department ?? '');
    setCgpa(user.cgpa !== undefined ? String(user.cgpa) : '');
    setCompanyName(user.companyName ?? '');
  }, [user]);

  const updateMutation = useMutation({
    mutationFn: () =>
      apiRequest<UserProfile>('/users/me', {
        method: 'PATCH',
        token: idToken,
        body: {
          fullName: fullName.trim(),
          ...(department.trim() ? { department: department.trim() } : {}),
          ...(cgpa.trim() ? { cgpa: Number(cgpa) } : {}),
          ...(companyName.trim() ? { companyName: companyName.trim() } : {})
        }
      }),
    onSuccess: async () => {
      setSavedMsg('Profile saved.');
      setError(null);
      await refreshProfile();
    },
    onError: (err) => {
      setSavedMsg(null);
      setError(err instanceof ApiClientError ? err.message : 'Unable to update profile.');
    }
  });

  const updatePwdMutation = useMutation({
    mutationFn: () =>
      apiRequest('/auth/password/set', {
        method: 'POST',
        token: idToken,
        body: { resetToken: passwordResetToken, newPassword }
      }),
    onSuccess: () => {
      setPasswordStep('REQUEST_OTP');
      setPasswordOtp('');
      setPasswordResetToken('');
      setNewPassword('');
      setConfirmPassword('');
      setPwdErr(null);
      setPwdMsg('Password updated after email verification. Sign in with your new password.');
    },
    onError: (err) => {
      setPwdMsg(null);
      setPwdErr(err instanceof ApiClientError ? err.message : 'Unable to save password.');
    }
  });

  const requestPasswordOtp = async () => {
    if (!user?.email) {
      setPwdErr('Unable to verify your account email.');
      return;
    }
    setPwdErr(null);
    setPwdMsg(null);
    try {
      await apiRequest('/auth/password/forgot', {
        method: 'POST',
        body: { email: user.email }
      });
      setPasswordStep('VERIFY_OTP');
      setPwdMsg(`If an account exists for ${user.email}, a verification code is on its way.`);
    } catch (err) {
      setPwdErr(err instanceof ApiClientError ? err.message : 'Unable to send a verification code.');
    }
  };

  const verifyPasswordOtp = async () => {
    if (!user?.email) {
      setPwdErr('Unable to verify your account email.');
      return;
    }
    setPwdErr(null);
    try {
      const response = await apiRequest<{ resetToken: string }>('/auth/password/verify-otp', {
        method: 'POST',
        body: { email: user.email, otp: passwordOtp.trim() }
      });
      setPasswordResetToken(response.data.resetToken);
      setPasswordStep('SET_PASSWORD');
      setPwdMsg(null);
    } catch (err) {
      setPwdErr(err instanceof ApiClientError ? err.message : 'Invalid or expired verification code.');
    }
  };

  const savePassword = () => {
    const parsed = passwordResetFormSchema.safeParse({ newPassword, confirmPassword });
    if (!parsed.success) {
      setPwdErr(parsed.error.issues[0]?.message ?? 'Enter a valid password.');
      return;
    }
    setPwdErr(null);
    updatePwdMutation.mutate();
  };

  const cancelPasswordChange = () => {
    setPasswordStep('REQUEST_OTP');
    setPasswordOtp('');
    setPasswordResetToken('');
    setNewPassword('');
    setConfirmPassword('');
    setPwdErr(null);
    setPwdMsg(null);
  };

  return (
    <RoleGuard allowedRoles={['STUDENT', 'RECRUITER', 'TPO']}>
      <div className="mx-auto max-w-2xl space-y-6">
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-lg font-extrabold text-white">
              {(user?.fullName ?? 'PT').slice(0, 2).toUpperCase()}
            </span>
            <div>
              <h1 className="text-xl font-bold text-slate-900">{user?.fullName}</h1>
              <p className="flex items-center gap-1.5 text-sm text-slate-600">
                <Mail className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                {user?.email}
              </p>
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {user?.role} • {user?.status}
              </span>
            </div>
          </div>
          {user?.role === 'TPO' && (
            <div className="flex flex-wrap gap-2">
              <Link
                href="/tpo/drives"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
                Manage Drives
              </Link>
              <Link
                href="/tpo/students"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                Monitor Students
              </Link>
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">Edit Profile Details</h2>
          </div>

          {error && <div className="mt-3"><ErrorBanner message={error} /></div>}
          {savedMsg && (
            <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
              {savedMsg}
            </p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate();
            }}
            className="mt-4 space-y-4"
          >
            <div>
              <label htmlFor="prof-name" className="block text-xs font-semibold text-slate-700">
                Full Name
              </label>
              <input
                id="prof-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {user?.role === 'STUDENT' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="prof-dept" className="block text-xs font-semibold text-slate-700">
                    Department
                  </label>
                  <input
                    id="prof-dept"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="prof-cgpa" className="block text-xs font-semibold text-slate-700">
                    CGPA
                  </label>
                  <input
                    id="prof-cgpa"
                    type="number"
                    step="0.01"
                    value={cgpa}
                    onChange={(e) => setCgpa(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            )}

            {user?.role === 'RECRUITER' && (
              <div>
                <label htmlFor="prof-company" className="block text-xs font-semibold text-slate-700">
                  Company Name
                </label>
                <input
                  id="prof-company"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            <Button type="submit" disabled={updateMutation.isPending}>
              <Save className="h-4 w-4" aria-hidden="true" />
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </form>
        </Card>

        <Card>
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">Set / Update Login Password</h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Verify a fresh code sent to your email before setting or changing your password.
          </p>

          {pwdErr && <div className="mt-3"><ErrorBanner message={pwdErr} /></div>}
          {pwdMsg && (
            <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
              {pwdMsg}
            </p>
          )}

          <div className="mt-4 space-y-3">
            {passwordStep === 'REQUEST_OTP' ? (
              <Button type="button" onClick={() => void requestPasswordOtp()}>
                <Mail className="h-4 w-4" aria-hidden="true" />
                Send verification code to {user?.email}
              </Button>
            ) : passwordStep === 'VERIFY_OTP' ? (
              <>
                <p className="text-sm text-slate-600">
                  Enter the code emailed to <strong>{user?.email}</strong> to continue.
                </p>
                <label htmlFor="prof-password-otp" className="block text-xs font-semibold text-slate-700">
                  Email verification code
                </label>
                <input
                  id="prof-password-otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={passwordOtp}
                  onChange={(e) => setPasswordOtp(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" onClick={cancelPasswordChange}>
                    Cancel
                  </Button>
                  <Button type="button" onClick={() => void verifyPasswordOtp()}>
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    Verify code
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-slate-600">
                  Verification succeeded. Choose a strong password and confirm it.
                </p>
                <div>
                  <label htmlFor="prof-new-pwd" className="block text-xs font-semibold text-slate-700">
                    New password
                  </label>
                  <input
                    id="prof-new-pwd"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="prof-confirm-pwd" className="block text-xs font-semibold text-slate-700">
                    Confirm new password
                  </label>
                  <input
                    id="prof-confirm-pwd"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" onClick={cancelPasswordChange}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={savePassword}
                    disabled={updatePwdMutation.isPending}
                  >
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    {updatePwdMutation.isPending ? 'Saving...' : 'Save Password'}
                  </Button>
                </div>
              </>
            )}
          </div>
        </Card>
      </div>
    </RoleGuard>
  );
}
