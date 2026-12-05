'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { Button, Card, EmptyState, ErrorBanner, SkeletonCard, StatusPill } from '@/components/ui/primitives';
import type { Application, ApplicationStatus, PlacementDrive } from '@/types/api';

export default function RecruiterDashboardPage() {
  const { idToken } = useAuth();
  const queryClient = useQueryClient();
  const [selectedDriveId, setSelectedDriveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const drivesQuery = useQuery({
    queryKey: ['drives', 'recruiter'],
    enabled: Boolean(idToken),
    queryFn: () => apiRequest<PlacementDrive[]>('/drives?limit=25', { token: idToken })
  });

  const activeDriveId = selectedDriveId ?? drivesQuery.data?.data[0]?.driveId ?? null;

  const applicantsQuery = useQuery({
    queryKey: ['applications', 'drive', activeDriveId],
    enabled: Boolean(idToken && activeDriveId),
    queryFn: () =>
      apiRequest<Application[]>(`/drives/${activeDriveId}/applications?limit=50`, {
        token: idToken
      })
  });

  const statusMutation = useMutation({
    mutationFn: ({ applicationId, status }: { applicationId: string; status: ApplicationStatus }) =>
      apiRequest(`/applications/${applicationId}/status`, {
        method: 'PATCH',
        token: idToken,
        body: { status }
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['applications'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Status update failed.');
    }
  });

  const scheduleRoundMutation = useMutation({
    mutationFn: (applicationId: string) =>
      apiRequest(`/applications/${applicationId}/rounds`, {
        method: 'POST',
        token: idToken,
        body: {
          roundNumber: 1,
          title: 'Technical Interview 1',
          scheduledAt: new Date(Date.now() + 86400_000).toISOString(),
          mode: 'ONLINE',
          meetingLinkOrVenue: 'https://meet.example.com/placetrack'
        }
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['applications'] }),
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Could not schedule round.')
  });

  const issueOfferMutation = useMutation({
    mutationFn: (applicationId: string) =>
      apiRequest(`/applications/${applicationId}/offer`, {
        method: 'POST',
        token: idToken,
        body: {
          packageLpa: 12,
          joiningDate: '2027-07-01',
          notes: 'Full-time offer'
        }
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['applications'] }),
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Could not issue offer.')
  });

  return (
    <RoleGuard allowedRoles={['RECRUITER', 'TPO']}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Recruiter Applicant Workspace</h1>
          <p className="text-sm text-slate-600">
            Review applicants for assigned drives, shortlist candidates, schedule rounds, and issue offers.
          </p>
        </div>

        {error && <ErrorBanner message={error} />}

        {drivesQuery.isLoading ? (
          <SkeletonCard />
        ) : !drivesQuery.data?.data.length ? (
          <EmptyState
            title="No drives assigned"
            description="Ask your TPO administrator to assign you to a placement drive."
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
                    onClick={() => setSelectedDriveId(d.driveId)}
                    className={`w-full rounded-lg px-3 py-2 text-left text-sm transition ${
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
            </Card>

            <Card className="space-y-4 lg:col-span-3">
              <h2 className="text-base font-semibold text-slate-900">Applicants</h2>
              {applicantsQuery.isLoading ? (
                <SkeletonCard />
              ) : !applicantsQuery.data?.data.length ? (
                <EmptyState title="No applicants yet" description="Applications will appear here as students apply." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Student</th>
                        <th className="py-2 pr-4">Dept / CGPA</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {applicantsQuery.data.data.map((app) => (
                        <tr key={app.applicationId}>
                          <td className="py-3 pr-4">
                            <div className="font-medium text-slate-900">{app.studentName}</div>
                            <div className="text-xs text-slate-500">{app.studentEmail}</div>
                          </td>
                          <td className="py-3 pr-4 text-xs text-slate-600">
                            {app.studentDepartment ?? 'N/A'} • {app.studentCgpa ?? 'N/A'}
                          </td>
                          <td className="py-3 pr-4">
                            <StatusPill status={app.status} />
                          </td>
                          <td className="flex flex-wrap gap-1.5 py-3">
                            {app.status === 'APPLIED' && (
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  statusMutation.mutate({ applicationId: app.applicationId, status: 'SHORTLISTED' })
                                }
                              >
                                Shortlist
                              </Button>
                            )}
                            {app.status === 'SHORTLISTED' && (
                              <>
                                <Button
                                  variant="secondary"
                                  onClick={() => scheduleRoundMutation.mutate(app.applicationId)}
                                >
                                  Schedule Round
                                </Button>
                                <Button
                                  onClick={() =>
                                    statusMutation.mutate({ applicationId: app.applicationId, status: 'SELECTED' })
                                  }
                                >
                                  Select
                                </Button>
                              </>
                            )}
                            {app.status === 'SELECTED' && (
                              <Button onClick={() => issueOfferMutation.mutate(app.applicationId)}>
                                Issue Offer
                              </Button>
                            )}
                            {!['OFFERED', 'REJECTED', 'WITHDRAWN'].includes(app.status) && (
                              <Button
                                variant="danger"
                                onClick={() =>
                                  statusMutation.mutate({ applicationId: app.applicationId, status: 'REJECTED' })
                                }
                              >
                                Reject
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </RoleGuard>
  );
}
