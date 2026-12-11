'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Award,
  CalendarClock,
  ExternalLink,
  FileDown,
  FileText,
  MessageSquare,
  Video
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { ModalDialog, useFeedback } from '@/components/ui/Feedback';
import { CursorPagination } from '@/components/ui/CursorPagination';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  SkeletonCard,
  StatusPill
} from '@/components/ui/primitives';
import { useCursorPagination } from '@/hooks/useCursorPagination';
import type { Application, InterviewRound, OfferRecord } from '@/types/api';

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
  const { showFeedback } = useFeedback();
  const pagination = useCursorPagination();
  const [withdrawTarget, setWithdrawTarget] = useState<string | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<Application | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['applications', 'mine', pagination.cursor],
    enabled: Boolean(idToken),
    queryFn: () => {
      const params = new URLSearchParams({ limit: '50' });
      if (pagination.cursor) params.set('cursor', pagination.cursor);
      return apiRequest<Application[]>(`/users/me/applications?${params.toString()}`, { token: idToken });
    }
  });

  const handleViewResume = async (resumeDocId: string, applicationId: string) => {
    setError(null);
    try {
      const res = await apiRequest<{ downloadUrl: string }>(
        `/documents/${resumeDocId}/download-url`,
        {
          method: 'POST',
          token: idToken,
          body: { applicationId }
        }
      );
      window.open(res.data.downloadUrl, '_blank', 'noopener,noreferrer');
      showFeedback({ type: 'success', message: 'Opened uploaded resume in a new tab.' });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to open uploaded resume.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    }
  };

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
      showFeedback({ type: 'info', message: 'Application withdrawn.' });
    },
    onError: (err) => {
      setWithdrawTarget(null);
      const msg = err instanceof ApiClientError ? err.message : 'Withdrawal failed.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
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
              const companyName = app.companyName;
              const roleTitle = app.roleTitle;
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
                      <Link
                        href={`/messages?applicationId=${app.applicationId}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                        Chat with Recruiter
                      </Link>
                      {app.resumeDocId && (
                        <Button
                          variant="secondary"
                          onClick={() => void handleViewResume(app.resumeDocId!, app.applicationId)}
                        >
                          <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                          View Resume
                        </Button>
                      )}
                      <Button variant="secondary" onClick={() => setDetailsTarget(app)}>
                        <Video className="h-3.5 w-3.5" aria-hidden="true" />
                        Rounds &amp; Offer
                      </Button>
                      {canWithdraw && (
                        <Button variant="secondary" onClick={() => setWithdrawTarget(app.applicationId)}>
                          Withdraw
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
        <CursorPagination
          page={pagination.page}
          hasPrevious={pagination.hasPrevious}
          hasNext={Boolean(data?.meta.nextCursor)}
          isLoading={isLoading}
          onPrevious={pagination.previous}
          onNext={() => pagination.next(data?.meta.nextCursor)}
        />

        <ModalDialog
          open={Boolean(detailsTarget)}
          title={
            detailsTarget
              ? `${detailsTarget.companyName ?? 'Application'} — Rounds & Offer`
              : 'Application Details'
          }
          onClose={() => setDetailsTarget(null)}
          maxWidthClass="max-w-2xl"
        >
          {detailsTarget && <ApplicationDetailsPanel application={detailsTarget} idToken={idToken} />}
        </ModalDialog>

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
