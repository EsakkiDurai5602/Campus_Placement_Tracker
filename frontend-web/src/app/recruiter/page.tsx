'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  FileDown,
  MessageSquare,
  Video
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { ModalDialog, useFeedback } from '@/components/ui/Feedback';
import { CursorPagination } from '@/components/ui/CursorPagination';
import { Button, Card, EmptyState, ErrorBanner, SkeletonCard, StatusPill } from '@/components/ui/primitives';
import { useCursorPagination } from '@/hooks/useCursorPagination';
import type { Application, ApplicationStatus, InterviewRound, PlacementDrive } from '@/types/api';

function ApplicantWorkflowPanel({
  application,
  idToken,
  onSuccess,
  onError
}: {
  application: Application;
  idToken: string | null;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const [roundTitle, setRoundTitle] = useState('Technical Interview 1');
  const [roundNumber, setRoundNumber] = useState('1');
  const [mode, setMode] = useState<'ONLINE' | 'IN_PERSON'>('ONLINE');
  const [meetingLink, setMeetingLink] = useState('https://meet.google.com/placetrack-round');
  const [packageLpa, setPackageLpa] = useState('12');
  const [joiningDate, setJoiningDate] = useState('2027-07-01');
  const [offerNotes, setOfferNotes] = useState('Full-time offer letter issued via PlaceTrack.');

  const roundsQuery = useQuery({
    queryKey: ['rounds', application.applicationId],
    enabled: Boolean(idToken),
    queryFn: () =>
      apiRequest<InterviewRound[]>(`/applications/${application.applicationId}/rounds`, {
        token: idToken
      })
  });

  const scheduleMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/applications/${application.applicationId}/rounds`, {
        method: 'POST',
        token: idToken,
        body: {
          roundNumber: Number(roundNumber) || 1,
          title: roundTitle.trim() || 'Interview Round',
          scheduledAt: new Date(Date.now() + 86400_000).toISOString(),
          mode,
          ...(meetingLink.trim() ? { meetingLinkOrVenue: meetingLink.trim() } : {})
        }
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['applications'] });
      void queryClient.invalidateQueries({ queryKey: ['rounds', application.applicationId] });
      onSuccess(`Scheduled Round ${roundNumber}: ${roundTitle}`);
    },
    onError: (err) => onError(err instanceof ApiClientError ? err.message : 'Failed to schedule round.')
  });

  const scoreRoundMutation = useMutation({
    mutationFn: ({ roundId, outcome }: { roundId: string; outcome: 'PASSED' | 'FAILED' }) =>
      apiRequest(`/applications/${application.applicationId}/rounds/${roundId}`, {
        method: 'PATCH',
        token: idToken,
        body: { outcome }
      }),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['rounds', application.applicationId] });
      onSuccess(`Round marked as ${vars.outcome}.`);
    },
    onError: (err) => onError(err instanceof ApiClientError ? err.message : 'Failed to update round.')
  });

  const offerMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/applications/${application.applicationId}/offer`, {
        method: 'POST',
        token: idToken,
        body: {
          packageLpa: Number(packageLpa) || 10,
          joiningDate: joiningDate.trim() || '2027-07-01',
          ...(offerNotes.trim() ? { notes: offerNotes.trim() } : {})
        }
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['applications'] });
      onSuccess(`Official offer issued to ${application.studentName}.`);
    },
    onError: (err) => onError(err instanceof ApiClientError ? err.message : 'Failed to issue offer.')
  });

  const rounds = roundsQuery.data?.data ?? [];

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
      <div>
        <p className="font-semibold text-slate-800">Scheduled Interview Rounds ({rounds.length})</p>
        {rounds.length === 0 ? (
          <p className="mt-1 text-slate-500">No rounds scheduled yet.</p>
        ) : (
          <div className="mt-1.5 space-y-1.5">
            {rounds.map((r) => (
              <div
                key={r.roundId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    Round {r.roundNumber}: {r.title}
                  </span>{' '}
                  <span className="text-slate-500">
                    ({r.mode} • {new Date(r.scheduledAt).toLocaleString()})
                  </span>
                  {r.meetingLinkOrVenue && (
                    <p className="text-[11px] text-indigo-700">{r.meetingLinkOrVenue}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusPill status={r.outcome} />
                  {r.outcome === 'SCHEDULED' && (
                    <>
                      <Button
                        variant="secondary"
                        onClick={() => scoreRoundMutation.mutate({ roundId: r.roundId, outcome: 'PASSED' })}
                      >
                        Pass
                      </Button>
                      <Button
                        variant="danger"
                        onClick={() => scoreRoundMutation.mutate({ roundId: r.roundId, outcome: 'FAILED' })}
                      >
                        Fail
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {['SHORTLISTED', 'INTERVIEW_SCHEDULED'].includes(application.status) && (
        <div className="grid gap-2 border-t border-slate-200 pt-2 sm:grid-cols-5">
          <input
            value={roundNumber}
            onChange={(e) => setRoundNumber(e.target.value)}
            placeholder="#"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          />
          <input
            value={roundTitle}
            onChange={(e) => setRoundTitle(e.target.value)}
            placeholder="Round Title"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-2"
          />
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as 'ONLINE' | 'IN_PERSON')}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="ONLINE">ONLINE</option>
            <option value="IN_PERSON">IN_PERSON</option>
          </select>
          <Button
            variant="secondary"
            onClick={() => scheduleMutation.mutate()}
            disabled={scheduleMutation.isPending}
          >
            <Video className="h-3.5 w-3.5" aria-hidden="true" />
            Schedule Round
          </Button>
          <input
            value={meetingLink}
            onChange={(e) => setMeetingLink(e.target.value)}
            placeholder="Meeting Link or Venue"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-5"
          />
        </div>
      )}

      {application.status === 'SELECTED' && (
        <div className="grid gap-2 border-t border-slate-200 pt-2 sm:grid-cols-4">
          <input
            type="number"
            step="0.5"
            value={packageLpa}
            onChange={(e) => setPackageLpa(e.target.value)}
            placeholder="Package LPA"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          />
          <input
            value={joiningDate}
            onChange={(e) => setJoiningDate(e.target.value)}
            placeholder="YYYY-MM-DD"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          />
          <input
            value={offerNotes}
            onChange={(e) => setOfferNotes(e.target.value)}
            placeholder="Offer notes"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          />
          <Button onClick={() => offerMutation.mutate()} disabled={offerMutation.isPending}>
            <Award className="h-3.5 w-3.5" aria-hidden="true" />
            Issue Offer
          </Button>
        </div>
      )}
    </div>
  );
}

export default function RecruiterDashboardPage() {
  const { idToken } = useAuth();
  const queryClient = useQueryClient();
  const { showFeedback } = useFeedback();
  const [selectedDriveId, setSelectedDriveId] = useState<string | null>(null);
  const [workflowTarget, setWorkflowTarget] = useState<Application | null>(null);
  const [error, setError] = useState<string | null>(null);
  const drivesPagination = useCursorPagination();
  const applicationsPagination = useCursorPagination();

  const drivesQuery = useQuery({
    queryKey: ['drives', 'recruiter', drivesPagination.cursor],
    enabled: Boolean(idToken),
    queryFn: () => {
      const params = new URLSearchParams({ limit: '25' });
      if (drivesPagination.cursor) params.set('cursor', drivesPagination.cursor);
      return apiRequest<PlacementDrive[]>(`/drives?${params.toString()}`, { token: idToken });
    }
  });

  const activeDriveId = selectedDriveId ?? drivesQuery.data?.data[0]?.driveId ?? null;

  const applicantsQuery = useQuery({
    queryKey: ['applications', 'drive', activeDriveId, applicationsPagination.cursor],
    enabled: Boolean(idToken && activeDriveId),
    queryFn: () => {
      const params = new URLSearchParams({ limit: '50' });
      if (applicationsPagination.cursor) params.set('cursor', applicationsPagination.cursor);
      return apiRequest<Application[]>(
        `/drives/${activeDriveId}/applications?${params.toString()}`,
        { token: idToken }
      );
    }
  });

  const statusMutation = useMutation({
    mutationFn: ({ applicationId, status }: { applicationId: string; status: ApplicationStatus }) =>
      apiRequest(`/applications/${applicationId}/status`, {
        method: 'PATCH',
        token: idToken,
        body: { status }
      }),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['applications'] });
      showFeedback({ type: 'success', message: `Applicant status updated to ${vars.status}.` });
    },
    onError: (err) => {
      const msg = err instanceof ApiClientError ? err.message : 'Status update failed.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    }
  });

  const handleDownloadResume = async (resumeDocId: string, applicationId: string) => {
    setError(null);
    try {
      const res = await apiRequest<{ downloadUrl: string }>(`/documents/${resumeDocId}/download-url`, {
        method: 'POST',
        token: idToken,
        body: { applicationId }
      });
      window.open(res.data.downloadUrl, '_blank', 'noopener,noreferrer');
      showFeedback({ type: 'success', message: 'Opened candidate resume in a new tab.' });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to fetch resume URL.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    }
  };

  return (
    <RoleGuard allowedRoles={['RECRUITER', 'TPO']}>
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
            <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
            Recruiter Workspace
          </div>
          <h1 className="mt-1.5 text-2xl font-bold text-slate-900">Recruiter Applicant Workspace</h1>
          <p className="text-sm text-slate-600">
            Review applicants for assigned drives, inspect resumes, shortlist, schedule rounds, and issue offers.
          </p>
        </div>

        {error && <ErrorBanner message={error} />}

        {drivesQuery.isLoading ? (
          <SkeletonCard />
        ) : !drivesQuery.data?.data.length ? (
          <EmptyState
            title="No drives assigned"
            description="Ask your TPO administrator to assign your Recruiter account to a placement drive."
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-4">
            <Card className="space-y-2 lg:col-span-1">
              <h2 className="text-sm font-semibold text-slate-700">Assigned Drives</h2>
              <div className="space-y-1">
                {drivesQuery.data.data.map((d) => (
                  <button
                    key={d.driveId}
                    type="button"
                    onClick={() => {
                      applicationsPagination.reset();
                      setSelectedDriveId(d.driveId);
                    }}
                    className={`w-full rounded-xl px-3 py-2.5 text-left text-sm transition ${
                      activeDriveId === d.driveId
                        ? 'bg-indigo-50 font-semibold text-indigo-700'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div>{d.companyName}</div>
                    <div className="text-xs text-slate-500">{d.roleTitle}</div>
                  </button>
                ))}
              </div>
              <CursorPagination
                page={drivesPagination.page}
                hasPrevious={drivesPagination.hasPrevious}
                hasNext={Boolean(drivesQuery.data?.meta.nextCursor)}
                isLoading={drivesQuery.isLoading}
                onPrevious={() => {
                  applicationsPagination.reset();
                  setSelectedDriveId(null);
                  drivesPagination.previous();
                }}
                onNext={() => {
                  applicationsPagination.reset();
                  setSelectedDriveId(null);
                  drivesPagination.next(drivesQuery.data?.meta.nextCursor);
                }}
              />
            </Card>

            <Card className="space-y-4 lg:col-span-3">
              <h2 className="text-base font-semibold text-slate-900">Applicants</h2>
              {applicantsQuery.isLoading ? (
                <SkeletonCard />
              ) : !applicantsQuery.data?.data.length ? (
                <EmptyState title="No applicants yet" description="Applications will appear here as students apply." />
              ) : (
                <div className="space-y-3">
                  {applicantsQuery.data.data.map((app) => (
                      <div
                        key={app.applicationId}
                        className="rounded-xl border border-slate-200 p-4 transition hover:border-slate-300"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-900">{app.studentName}</span>
                              <StatusPill status={app.status} />
                            </div>
                            <p className="text-xs text-slate-500">
                              {app.studentEmail} • {app.studentDepartment ?? 'N/A'} • CGPA{' '}
                              {app.studentCgpa ?? 'N/A'}
                            </p>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            <Link
                              href={`/messages?applicationId=${app.applicationId}`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                              Chat
                            </Link>
                            {app.resumeDocId && (
                              <Button
                                variant="secondary"
                                onClick={() => void handleDownloadResume(app.resumeDocId!, app.applicationId)}
                              >
                                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                                Resume
                              </Button>
                            )}
                            {(app.status === 'APPLIED' || app.status === 'UNDER_REVIEW') && (
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  statusMutation.mutate({
                                    applicationId: app.applicationId,
                                    status: 'SHORTLISTED'
                                  })
                                }
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Shortlist
                              </Button>
                            )}
                            {['SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED', 'OFFERED'].includes(app.status) && (
                              <Button
                                variant="secondary"
                                onClick={() => setWorkflowTarget(app)}
                              >
                                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                                Rounds &amp; Offer
                              </Button>
                            )}
                            {['SHORTLISTED', 'INTERVIEW_SCHEDULED'].includes(app.status) && (
                              <Button
                                onClick={() =>
                                  statusMutation.mutate({
                                    applicationId: app.applicationId,
                                    status: 'SELECTED'
                                  })
                                }
                              >
                                Select
                              </Button>
                            )}
                            {!['OFFERED', 'REJECTED', 'WITHDRAWN'].includes(app.status) && (
                              <Button
                                variant="danger"
                                onClick={() =>
                                  statusMutation.mutate({
                                    applicationId: app.applicationId,
                                    status: 'REJECTED'
                                  })
                                }
                              >
                                Reject
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                  ))}
                </div>
              )}
              <CursorPagination
                page={applicationsPagination.page}
                hasPrevious={applicationsPagination.hasPrevious}
                hasNext={Boolean(applicantsQuery.data?.meta.nextCursor)}
                isLoading={applicantsQuery.isLoading}
                onPrevious={applicationsPagination.previous}
                onNext={() => applicationsPagination.next(applicantsQuery.data?.meta.nextCursor)}
              />
            </Card>
          </div>
        )}

        <ModalDialog
          open={Boolean(workflowTarget)}
          title={workflowTarget ? `${workflowTarget.studentName} — Rounds & Offer` : 'Applicant Workflow'}
          onClose={() => setWorkflowTarget(null)}
          maxWidthClass="max-w-2xl"
        >
          {workflowTarget && (
            <ApplicantWorkflowPanel
              application={
                applicantsQuery.data?.data.find((a) => a.applicationId === workflowTarget.applicationId) ??
                workflowTarget
              }
              idToken={idToken}
              onSuccess={(msg) => showFeedback({ type: 'success', message: msg })}
              onError={(msg) => {
                setError(msg);
                showFeedback({ type: 'error', message: msg });
              }}
            />
          )}
        </ModalDialog>
      </div>
    </RoleGuard>
  );
}
