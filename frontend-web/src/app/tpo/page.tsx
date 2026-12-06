'use client';

import Link from 'next/link';
import { Award, Briefcase, CheckCircle2, ShieldCheck, Sparkles, Users } from 'lucide-react';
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
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">TPO Analytics Dashboard</h1>
            <p className="text-sm text-slate-600">
              Real-time placement metrics powered by materialized DynamoDB counters.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/tpo/drives"
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Briefcase className="h-4 w-4" aria-hidden="true" />
              Manage Drives
            </Link>
            <Link
              href="/tpo/students"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              Monitor Students
            </Link>
            <Link
              href="/tpo/audit"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Audit &amp; Staff
            </Link>
          </div>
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
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Total Drives</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900">{summary.totalDrives}</p>
                </div>
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                  <Briefcase className="h-5 w-5" aria-hidden="true" />
                </span>
              </Card>
              <Card className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Published Drives</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-700">{summary.publishedDrives}</p>
                </div>
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </span>
              </Card>
              <Card className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Shortlisted</p>
                  <p className="mt-1 text-2xl font-bold text-violet-700">{summary.statusCounts.SHORTLISTED}</p>
                </div>
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </span>
              </Card>
              <Card className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Offers Issued</p>
                  <p className="mt-1 text-2xl font-bold text-indigo-700">{summary.statusCounts.OFFERED}</p>
                </div>
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Award className="h-5 w-5" aria-hidden="true" />
                </span>
              </Card>
            </div>
            <TpoCharts summary={summary} daily={dailyQuery.data?.data ?? []} />
          </>
        )}
      </div>
    </RoleGuard>
  );
}
