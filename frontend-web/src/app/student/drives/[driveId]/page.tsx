'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Calendar, GraduationCap, Layers, MapPin } from 'lucide-react';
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
          <Link
            href="/student"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-indigo-700"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Drives
          </Link>
          <Card className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-base font-extrabold text-indigo-700">
                  {drive.companyName.slice(0, 2).toUpperCase()}
                </span>
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">{drive.companyName}</h1>
                  <p className="text-base font-semibold text-indigo-600">{drive.roleTitle}</p>
                </div>
              </div>
              <StatusPill status={drive.status} />
            </div>
            <p className="text-sm leading-relaxed text-slate-700">{drive.description}</p>
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex items-center gap-2">
                <GraduationCap className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                <span>Min CGPA: <strong>{drive.eligibility.minCgpa}</strong></span>
              </div>
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                <span>Depts: <strong>{drive.eligibility.allowedDepartments.join(', ')}</strong></span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                <span>Locations: <strong>{drive.locations.join(', ')}</strong></span>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                <span>Closes: <strong>{new Date(drive.closeAt).toLocaleDateString()}</strong></span>
              </div>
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
