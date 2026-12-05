'use client';

import React, { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { DocumentUploader } from '@/features/documents/DocumentUploader';
import { Button, Card, ErrorBanner, SkeletonCard, StatusPill } from '@/components/ui/primitives';
import type { Application, PlacementDrive } from '@/types/api';

export default function StudentDriveDetailPage() {
  const params = useParams<{ driveId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { idToken } = useAuth();
  const [resumeDocId, setResumeDocId] = useState<string | undefined>(undefined);
  const [coverNote, setCoverNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['drives', 'detail', params.driveId],
    enabled: Boolean(idToken && params.driveId),
    queryFn: () => apiRequest<PlacementDrive>(`/drives/${params.driveId}`, { token: idToken })
  });

  const applyMutation = useMutation({
    mutationFn: () =>
      apiRequest<Application>(`/drives/${params.driveId}/applications`, {
        method: 'POST',
        token: idToken,
        body: {
          ...(resumeDocId ? { resumeDocId } : {}),
          ...(coverNote.trim() ? { coverNote: coverNote.trim() } : {})
        }
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['applications'] });
      router.push('/student/applications');
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Unable to submit application.');
    }
  });

  const drive = data?.data;

  return (
    <RoleGuard allowedRoles={['STUDENT']}>
      {isLoading ? (
        <SkeletonCard />
      ) : !drive ? (
        <ErrorBanner message="Placement drive not found or unavailable." />
      ) : (
        <div className="mx-auto max-w-3xl space-y-6">
          <Card className="space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">{drive.companyName}</h1>
                <p className="text-base font-medium text-indigo-700">{drive.roleTitle}</p>
              </div>
              <StatusPill status={drive.status} />
            </div>
            <p className="text-sm leading-relaxed text-slate-700">{drive.description}</p>
            <div className="grid gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700 sm:grid-cols-3">
              <div>Min CGPA: <strong>{drive.eligibility.minCgpa}</strong></div>
              <div>Departments: <strong>{drive.eligibility.allowedDepartments.join(', ')}</strong></div>
              <div>Locations: <strong>{drive.locations.join(', ')}</strong></div>
            </div>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">Submit Application</h2>
            {error && <ErrorBanner message={error} />}

            <DocumentUploader
              purpose="RESUME"
              onUploaded={(doc) => setResumeDocId(doc.documentId)}
            />

            <div>
              <label htmlFor="cover-note" className="block text-sm font-medium text-slate-700">
                Cover Note (optional)
              </label>
              <textarea
                id="cover-note"
                rows={3}
                value={coverNote}
                onChange={(e) => setCoverNote(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Highlight relevant projects or internships..."
              />
            </div>

            <Button
              onClick={() => {
                setError(null);
                applyMutation.mutate();
              }}
              disabled={applyMutation.isPending}
            >
              {applyMutation.isPending ? 'Submitting...' : 'Submit Application'}
            </Button>
          </Card>
        </div>
      )}
    </RoleGuard>
  );
}
