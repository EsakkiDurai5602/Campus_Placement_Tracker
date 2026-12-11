'use client';

import React, { useState } from 'react';
import { Trash2, PlusCircle, Rocket, XCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { createDriveFormSchema } from '@/lib/validation/forms';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { ModalDialog, useFeedback } from '@/components/ui/Feedback';
import { CursorPagination } from '@/components/ui/CursorPagination';
import { Button, Card, ConfirmDialog, ErrorBanner, SkeletonCard, StatusPill } from '@/components/ui/primitives';
import { useCursorPagination } from '@/hooks/useCursorPagination';
import type { DriveStatus, PlacementDrive, UserProfile } from '@/types/api';

export default function TpoDrivesPage() {
  const { idToken } = useAuth();
  const queryClient = useQueryClient();
  const { showFeedback } = useFeedback();
  const [statusFilter, setStatusFilter] = useState<DriveStatus>('PUBLISHED');
  const drivesPagination = useCursorPagination();
  const recruitersPagination = useCursorPagination();
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedRecruiters, setSelectedRecruiters] = useState<string[]>([]);
  const [closeTarget, setCloseTarget] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const form = useForm({
    resolver: zodResolver(createDriveFormSchema),
    defaultValues: {
      minCgpa: 7.0,
      departmentsCsv: 'CSE,ECE',
      locationsCsv: 'Bengaluru',
      openAt: new Date().toISOString().slice(0, 16),
      closeAt: new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 16)
    }
  });

  const drivesQuery = useQuery({
    queryKey: ['drives', 'tpo', statusFilter, drivesPagination.cursor],
    enabled: Boolean(idToken),
    queryFn: () => {
      const params = new URLSearchParams({ status: statusFilter, limit: '25' });
      if (drivesPagination.cursor) params.set('cursor', drivesPagination.cursor);
      return apiRequest<PlacementDrive[]>(`/drives?${params.toString()}`, { token: idToken });
    }
  });

  const recruitersQuery = useQuery({
    queryKey: ['tpo', 'recruiters', recruitersPagination.cursor],
    enabled: Boolean(idToken),
    queryFn: () => {
      const params = new URLSearchParams({ role: 'RECRUITER', limit: '100' });
      if (recruitersPagination.cursor) params.set('cursor', recruitersPagination.cursor);
      return apiRequest<UserProfile[]>(`/users?${params.toString()}`, { token: idToken });
    }
  });

  const createMutation = useMutation({
    mutationFn: (values: ReturnType<typeof createDriveFormSchema.parse>) => {
      const manualIds = values.assignedRecruitersCsv
        ? values.assignedRecruitersCsv.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      const mergedRecruiters = Array.from(new Set([...selectedRecruiters, ...manualIds]));
      return apiRequest<PlacementDrive>('/drives', {
        method: 'POST',
        token: idToken,
        body: {
          companyName: values.companyName,
          roleTitle: values.roleTitle,
          description: values.description,
          eligibility: {
            minCgpa: values.minCgpa,
            allowedDepartments: values.departmentsCsv.split(',').map((s) => s.trim()).filter(Boolean)
          },
          locations: values.locationsCsv.split(',').map((s) => s.trim()).filter(Boolean),
          assignedRecruiterIds: mergedRecruiters,
          openAt: new Date(values.openAt).toISOString(),
          closeAt: new Date(values.closeAt).toISOString()
        }
      });
    },
    onSuccess: () => {
      form.reset();
      setSelectedRecruiters([]);
      setCreateOpen(false);
      drivesPagination.reset();
      setStatusFilter('DRAFT');
      void queryClient.invalidateQueries({ queryKey: ['drives'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      showFeedback({ type: 'success', message: 'Draft placement drive created.' });
    },
    onError: (err) => {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to create drive.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    }
  });

  const transitionMutation = useMutation({
    mutationFn: ({ driveId, action }: { driveId: string; action: 'publish' | 'close' }) =>
      apiRequest(`/drives/${driveId}/${action}`, { method: 'POST', token: idToken }),
    onSuccess: (_data, vars) => {
      setCloseTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['drives'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      showFeedback({
        type: 'success',
        message: vars.action === 'publish' ? 'Drive published to students.' : 'Drive closed.'
      });
    },
    onError: (err) => {
      const msg = err instanceof ApiClientError ? err.message : 'Transition failed.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: (driveId: string) =>
      apiRequest(`/drives/${driveId}`, { method: 'DELETE', token: idToken }),
    onSuccess: () => {
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['drives'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      showFeedback({ type: 'info', message: 'Placement drive archived.' });
    },
    onError: (err) => {
      setDeleteTarget(null);
      const msg = err instanceof ApiClientError ? err.message : 'Unable to remove drive.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    }
  });

  return (
    <RoleGuard allowedRoles={['TPO']}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-slate-900">Manage Placement Drives</h1>
          <Button onClick={() => setCreateOpen(true)}>
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            Create New Drive
          </Button>
        </div>
        {error && <ErrorBanner message={error} />}

        <ModalDialog
          open={createOpen}
          title="Create New Placement Drive (Draft)"
          onClose={() => setCreateOpen(false)}
          maxWidthClass="max-w-2xl"
        >
          <form
            onSubmit={form.handleSubmit((vals) => {
              setError(null);
              createMutation.mutate(vals);
            })}
            className="mt-4 grid gap-4 sm:grid-cols-2"
          >
            <div>
              <label htmlFor="drv-company" className="block text-xs font-medium text-slate-700">Company</label>
              <input id="drv-company" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('companyName')} />
            </div>
            <div>
              <label htmlFor="drv-role" className="block text-xs font-medium text-slate-700">Role Title</label>
              <input id="drv-role" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('roleTitle')} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="drv-desc" className="block text-xs font-medium text-slate-700">Description</label>
              <textarea id="drv-desc" rows={2} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('description')} />
            </div>
            <div>
              <label htmlFor="drv-depts" className="block text-xs font-medium text-slate-700">Departments (comma-separated)</label>
              <input id="drv-depts" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('departmentsCsv')} />
            </div>
            <div>
              <label htmlFor="drv-locs" className="block text-xs font-medium text-slate-700">Locations</label>
              <input id="drv-locs" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('locationsCsv')} />
            </div>
            <div>
              <label htmlFor="drv-cgpa" className="block text-xs font-medium text-slate-700">Minimum CGPA</label>
              <input id="drv-cgpa" type="number" step="0.1" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('minCgpa')} />
            </div>
            <div className="sm:col-span-2">
              <span className="block text-xs font-medium text-slate-700">
                Assign Provisioned Recruiters
              </span>
              {(recruitersQuery.data?.data ?? []).length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">
                  No Recruiters provisioned yet — add one under <strong>Audit &amp; Staff</strong> or enter IDs below.
                </p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {(recruitersQuery.data?.data ?? []).map((rec) => {
                    const checked = selectedRecruiters.includes(rec.userId);
                    return (
                      <button
                        key={rec.userId}
                        type="button"
                        onClick={() =>
                          setSelectedRecruiters((prev) =>
                            checked ? prev.filter((id) => id !== rec.userId) : [...prev, rec.userId]
                          )
                        }
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                          checked
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {checked ? '✓ ' : ''}
                        {rec.fullName} ({rec.email})
                      </button>
                    );
                  })}
                </div>
              )}
              <CursorPagination
                page={recruitersPagination.page}
                hasPrevious={recruitersPagination.hasPrevious}
                hasNext={Boolean(recruitersQuery.data?.meta.nextCursor)}
                isLoading={recruitersQuery.isLoading}
                onPrevious={recruitersPagination.previous}
                onNext={() => recruitersPagination.next(recruitersQuery.data?.meta.nextCursor)}
              />
              <label htmlFor="drv-recs" className="mt-2 block text-[11px] font-medium text-slate-500">
                Additional Recruiter IDs (optional comma-separated)
              </label>
              <input id="drv-recs" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('assignedRecruitersCsv')} />
            </div>
            <div>
              <label htmlFor="drv-open" className="block text-xs font-medium text-slate-700">Opens At</label>
              <input id="drv-open" type="datetime-local" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('openAt')} />
            </div>
            <div>
              <label htmlFor="drv-close" className="block text-xs font-medium text-slate-700">Closes At</label>
              <input id="drv-close" type="datetime-local" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" {...form.register('closeAt')} />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={createMutation.isPending}>
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                {createMutation.isPending ? 'Creating...' : 'Create Draft Drive'}
              </Button>
            </div>
          </form>
        </ModalDialog>

        <div className="flex flex-wrap gap-2">
          {(['DRAFT', 'PUBLISHED', 'CLOSED'] as DriveStatus[]).map((s) => (
            <Button
              key={s}
              variant={statusFilter === s ? 'primary' : 'secondary'}
              onClick={() => {
                drivesPagination.reset();
                setStatusFilter(s);
              }}
            >
              {s}
            </Button>
          ))}
        </div>

        {drivesQuery.isLoading ? (
          <SkeletonCard />
        ) : (
          <div className="space-y-3">
            {(drivesQuery.data?.data ?? []).map((d) => (
              <Card key={d.driveId} className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-slate-900">{d.companyName} — {d.roleTitle}</h3>
                    <StatusPill status={d.status} />
                  </div>
                  <p className="text-xs text-slate-500">Min CGPA {d.eligibility.minCgpa} • {d.locations.join(', ')}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {d.status === 'DRAFT' && (
                    <Button onClick={() => transitionMutation.mutate({ driveId: d.driveId, action: 'publish' })}>
                      <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                      Publish
                    </Button>
                  )}
                  {d.status === 'PUBLISHED' && (
                    <Button variant="secondary" onClick={() => setCloseTarget(d.driveId)}>
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Close Drive
                    </Button>
                  )}
                  <Button variant="danger" onClick={() => setDeleteTarget(d.driveId)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
        <CursorPagination
          page={drivesPagination.page}
          hasPrevious={drivesPagination.hasPrevious}
          hasNext={Boolean(drivesQuery.data?.meta.nextCursor)}
          isLoading={drivesQuery.isLoading}
          onPrevious={drivesPagination.previous}
          onNext={() => drivesPagination.next(drivesQuery.data?.meta.nextCursor)}
        />

        <ConfirmDialog
          open={Boolean(closeTarget)}
          title="Close Placement Drive?"
          description="Students will no longer be able to submit new applications to this drive."
          confirmLabel="Close Drive"
          onCancel={() => setCloseTarget(null)}
          onConfirm={() => {
            if (closeTarget) transitionMutation.mutate({ driveId: closeTarget, action: 'close' });
          }}
        />

        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="Remove Placement Drive?"
          description="This archives the drive and removes it from student and recruiter feeds."
          confirmLabel="Remove Drive"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => {
            if (deleteTarget) deleteMutation.mutate(deleteTarget);
          }}
        />
      </div>
    </RoleGuard>
  );
}
