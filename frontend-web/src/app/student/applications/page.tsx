'use client';

import React, { useState } from 'react';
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
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Placement Applications</h1>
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
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-500">{app.driveId}</span>
                      <StatusPill status={app.status} />
                    </div>
                    <p className="text-xs text-slate-500">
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
