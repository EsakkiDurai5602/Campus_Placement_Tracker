'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Award,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Video
} from 'lucide-react';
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
import type { Application, InterviewRound, OfferRecord, PlacementDrive } from '@/types/api';

function ApplicationDetailsPanel({
  application,
  idToken
}: {
  application: Application;
  idToken: string | null;
}) {
  const roundsQuery = useQuery({
    queryKey: ['student', 'rounds', application.applicationId],
    enabled: Boolean(idToken),
    queryFn: () =>
      apiRequest<InterviewRound[]>(`/applications/${application.applicationId}/rounds`, {
        token: idToken
      })
  });

  const offerQuery = useQuery({
    queryKey: ['student', 'offer', application.applicationId],
    enabled: Boolean(idToken && application.status === 'OFFERED'),
    queryFn: () =>
      apiRequest<OfferRecord>(`/applications/${application.applicationId}/offer`, {
        token: idToken
      })
  });

  const rounds = roundsQuery.data?.data ?? [];
  const offer = offerQuery.data?.data;

  return (
    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
      {offer && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
          <div className="flex items-center gap-2 font-bold text-emerald-800">
            <Award className="h-4 w-4" aria-hidden="true" />
            Official Offer Letter Issued
          </div>
          <div className="mt-2 grid gap-2 text-xs sm:grid-cols-3">
            <p>Package: <strong>{offer.packageLpa} LPA</strong></p>
            <p>Joining Date: <strong>{offer.joiningDate}</strong></p>
            <p>Issued: <strong>{new Date(offer.issuedAt).toLocaleDateString()}</strong></p>
          </div>
          {offer.notes && <p className="mt-2 text-xs text-emerald-800">{offer.notes}</p>}
        </div>
      )}

      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <Video className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
          Interview Rounds ({rounds.length})
        </p>
        {roundsQuery.isLoading ? (
          <p className="mt-1 text-xs text-slate-500">Loading interview schedule...</p>
        ) : rounds.length === 0 ? (
          <p className="mt-1 text-xs text-slate-500">No interview rounds scheduled yet.</p>
        ) : (
          <div className="mt-2 space-y-2">
            {rounds.map((r) => (
              <div
                key={r.roundId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    Round {r.roundNumber}: {r.title}
                  </p>
                  <p className="text-slate-600">
                    {r.mode} • {new Date(r.scheduledAt).toLocaleString()}
                  </p>
                  {r.meetingLinkOrVenue && (
                    <p className="font-medium text-indigo-700">{r.meetingLinkOrVenue}</p>
                  )}
                </div>
                <StatusPill status={r.outcome} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function StudentApplicationsPage() {
  const { idToken } = useAuth();
  const queryClient = useQueryClient();
  const [withdrawTarget, setWithdrawTarget] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['applications', 'mine'],
    enabled: Boolean(idToken),
    queryFn: () => apiRequest<Application[]>('/users/me/applications?limit=50', { token: idToken })
  });

  const drivesLookupQuery = useQuery({
    queryKey: ['drives', 'lookup'],
    enabled: Boolean(idToken),
    queryFn: () => apiRequest<PlacementDrive[]>('/drives?limit=100', { token: idToken })
  });

  const driveMap = new Map(
    (drivesLookupQuery.data?.data ?? []).map((drive) => [drive.driveId, drive])
  );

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
            Status changes, interview schedules, and offer letters appear live via WebSocket without refreshing.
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
              const canWithdraw = [
                'APPLIED',
                'UNDER_REVIEW',
                'SHORTLISTED',
                'INTERVIEW_SCHEDULED'
              ].includes(app.status);
              const showAuto =
                expandedId === app.applicationId ||
                app.status === 'INTERVIEW_SCHEDULED' ||
                app.status === 'OFFERED';
              const linkedDrive = driveMap.get(app.driveId);
              const companyName = app.companyName ?? linkedDrive?.companyName;
              const roleTitle = app.roleTitle ?? linkedDrive?.roleTitle;
              const driveLabel = companyName
                ? roleTitle
                  ? `${companyName} — ${roleTitle}`
                  : companyName
                : `Drive #${app.driveId.slice(0, 8)}`;

              return (
                <Card key={app.applicationId}>
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/student/drives/${app.driveId}`}
                          className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 hover:underline"
                        >
                          {driveLabel}
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                        <StatusPill status={app.status} />
                      </div>
                      <p className="flex items-center gap-1.5 text-xs text-slate-500">
                        <CalendarClock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        Applied {new Date(app.createdAt).toLocaleString()} • Last updated{' '}
                        {new Date(app.updatedAt).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        onClick={() =>
                          setExpandedId(showAuto ? null : app.applicationId)
                        }
                      >
                        {showAuto ? (
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Rounds &amp; Offer
                      </Button>
                      {canWithdraw && (
                        <Button variant="secondary" onClick={() => setWithdrawTarget(app.applicationId)}>
                          Withdraw
                        </Button>
                      )}
                    </div>
                  </div>

                  {showAuto && <ApplicationDetailsPanel application={app} idToken={idToken} />}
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
