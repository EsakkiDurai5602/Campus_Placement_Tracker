'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarClock, ExternalLink, FileText } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  SkeletonCard,
  StatusPill
} from '@/components/ui/primitives';
import type { Application } from '@/types/api';

export default function StudentApplicationsPage() {
  const { idToken } = useAuth();
  const queryClient = useQueryClient();
  const [withdrawTarget, setWithdrawTarget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['applications', 'mine'],
    enabled: Boolean(idToken),
    queryFn: () => apiRequest<Application[]>('/users/me/applications?limit=50', { token: idToken })
  });

  const withdrawMutation = useMutation({
    mutationFn: (applicationId: string) =>
      apiRequest(`/applications/${applicationId}/status`, {
        method: 'PATCH',
        token: idToken,
        body: { status: 'WITHDRAWN', reason: 'Student requested withdrawal' }
      }),
    onSuccess: () => {
      setWithdrawTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['applications'] });
    },
    onError: (err) => {
      setWithdrawTarget(null);
      setError(err instanceof ApiClientError ? err.message : 'Withdrawal failed.');
    }
  });

  return (
    <RoleGuard allowedRoles={['STUDENT']}>
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Application Tracker
          </div>
          <h1 className="mt-1.5 text-2xl font-bold text-slate-900">My Placement Applications</h1>
          <p className="text-sm text-slate-600">
            Status changes from recruiters appear live via WebSocket without refreshing the page.
          </p>
        </div>

        {error && <ErrorBanner message={error} />}

        {isLoading ? (
          <SkeletonCard />
        ) : !data?.data.length ? (
          <EmptyState
            title="No applications yet"
            description="Browse published drives and submit your first application."
          />
        ) : (
          <div className="space-y-3">
            {data.data.map((app) => {
              const canWithdraw = ['APPLIED', 'UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW_SCHEDULED'].includes(app.status);
              return (
                <Card key={app.applicationId} className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/student/drives/${app.driveId}`}
                        className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-indigo-700 hover:underline"
                      >
                        {app.driveId}
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Link>
                      <StatusPill status={app.status} />
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-slate-500">
                      <CalendarClock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      Applied {new Date(app.createdAt).toLocaleString()} • Last updated{' '}
                      {new Date(app.updatedAt).toLocaleString()}
                    </p>
                  </div>
                  {canWithdraw && (
                    <Button variant="secondary" onClick={() => setWithdrawTarget(app.applicationId)}>
                      Withdraw
                    </Button>
                  )}
                </Card>
              );
            })}
          </div>
        )}

        <ConfirmDialog
          open={Boolean(withdrawTarget)}
          title="Withdraw Application?"
          description="Withdrawing is permanent and cannot be undone."
          confirmLabel="Withdraw Application"
          onCancel={() => setWithdrawTarget(null)}
          onConfirm={() => {
            if (withdrawTarget) withdrawMutation.mutate(withdrawTarget);
          }}
        />
      </div>
    </RoleGuard>
  );
}
