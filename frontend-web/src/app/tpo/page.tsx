'use client';

import { useQuery } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { TpoCharts } from '@/features/dashboard/TpoCharts';
import { Card, ErrorBanner, SkeletonCard } from '@/components/ui/primitives';
import type { DailyMetric, DashboardSummary } from '@/types/api';

export default function TpoDashboardPage() {
  const { idToken } = useAuth();

  const summaryQuery = useQuery({
    queryKey: ['dashboard', 'summary'],
    enabled: Boolean(idToken),
    queryFn: () => apiRequest<DashboardSummary>('/dashboard/summary', { token: idToken })
  });

  const dailyQuery = useQuery({
    queryKey: ['dashboard', 'daily'],
    enabled: Boolean(idToken),
    queryFn: () => apiRequest<DailyMetric[]>('/dashboard/daily', { token: idToken })
  });

  const summary = summaryQuery.data?.data;

  return (
    <RoleGuard allowedRoles={['TPO']}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">TPO Analytics Dashboard</h1>
          <p className="text-sm text-slate-600">
            Real-time placement metrics powered by materialized DynamoDB counters.
          </p>
        </div>

        {(summaryQuery.error || dailyQuery.error) && (
          <ErrorBanner
            message={
              summaryQuery.error instanceof ApiClientError
                ? summaryQuery.error.message
                : 'Failed to load dashboard metrics.'
            }
          />
        )}

        {summaryQuery.isLoading || dailyQuery.isLoading || !summary ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-4">
              <Card>
                <p className="text-xs font-medium uppercase text-slate-500">Total Drives</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{summary.totalDrives}</p>
              </Card>
              <Card>
                <p className="text-xs font-medium uppercase text-slate-500">Published Drives</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700">{summary.publishedDrives}</p>
              </Card>
              <Card>
                <p className="text-xs font-medium uppercase text-slate-500">Shortlisted</p>
                <p className="mt-1 text-2xl font-bold text-violet-700">{summary.statusCounts.SHORTLISTED}</p>
              </Card>
              <Card>
                <p className="text-xs font-medium uppercase text-slate-500">Offers Issued</p>
                <p className="mt-1 text-2xl font-bold text-indigo-700">{summary.statusCounts.OFFERED}</p>
              </Card>
            </div>
            <TpoCharts summary={summary} daily={dailyQuery.data?.data ?? []} />
          </>
        )}
      </div>
    </RoleGuard>
  );
}
