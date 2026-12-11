'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, Search, ShieldAlert, Users } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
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
import type { Role, UserProfile } from '@/types/api';

export default function TpoStudentsMonitorPage() {
  const { idToken } = useAuth();
  const queryClient = useQueryClient();
  const pagination = useCursorPagination();
  const [roleFilter, setRoleFilter] = useState<Role>('STUDENT');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendingToggle, setPendingToggle] = useState<{
    userId: string;
    fullName: string;
    nextStatus: 'ACTIVE' | 'DISABLED';
  } | null>(null);

  const usersQuery = useQuery({
    queryKey: ['admin-users', roleFilter, search, pagination.cursor],
    enabled: Boolean(idToken),
    queryFn: () => {
      const params = new URLSearchParams({ role: roleFilter, limit: '100' });
      if (search.trim()) params.set('search', search.trim());
      if (pagination.cursor) params.set('cursor', pagination.cursor);
      return apiRequest<UserProfile[]>(`/users?${params.toString()}`, { token: idToken });
    }
  });

  const statusMutation = useMutation({
    mutationFn: ({ userId, status }: { userId: string; status: 'ACTIVE' | 'DISABLED' }) =>
      apiRequest<UserProfile>(`/users/${userId}/status`, {
        method: 'PATCH',
        token: idToken,
        body: { status }
      }),
    onSuccess: () => {
      setPendingToggle(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => {
      setPendingToggle(null);
      setError(err instanceof ApiClientError ? err.message : 'Unable to update user status.');
    }
  });

  const users = usersQuery.data?.data ?? [];
  const activeCount = users.filter((u) => u.status === 'ACTIVE').length;
  const blockedCount = users.length - activeCount;

  return (
    <RoleGuard allowedRoles={['TPO']}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Admin Monitoring &amp; Access Control
            </div>
            <h1 className="mt-1.5 text-2xl font-bold text-slate-900">Monitor &amp; Manage Users</h1>
            <p className="text-sm text-slate-600">
              Monitor registered students, CGPA/department records, and block or unblock access.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                placeholder="Search name, email, dept..."
                value={search}
                onChange={(e) => {
                  pagination.reset();
                  setSearch(e.target.value);
                }}
                className="rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => {
                pagination.reset();
                setRoleFilter(e.target.value as Role);
              }}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            >
              <option value="STUDENT">Students</option>
              <option value="RECRUITER">Recruiters</option>
              <option value="TPO">TPO Admins</option>
            </select>
          </div>
        </div>

        {error && <ErrorBanner message={error} />}

        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">Loaded Accounts</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{users.length}</p>
            </div>
            <Users className="h-6 w-6 text-indigo-600" aria-hidden="true" />
          </Card>
          <Card className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">Active</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">{activeCount}</p>
            </div>
            <CheckCircle2 className="h-6 w-6 text-emerald-600" aria-hidden="true" />
          </Card>
          <Card className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">Blocked</p>
              <p className="mt-1 text-2xl font-bold text-rose-700">{blockedCount}</p>
            </div>
            <ShieldAlert className="h-6 w-6 text-rose-600" aria-hidden="true" />
          </Card>
        </div>

        {usersQuery.isLoading ? (
          <SkeletonCard />
        ) : !users.length ? (
          <EmptyState
            title="No matching accounts"
            description="Adjust your role or search query to inspect student profiles."
          />
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">User</th>
                    <th className="py-2.5 pr-4">Email</th>
                    <th className="py-2.5 pr-4">Dept / Info</th>
                    <th className="py-2.5 pr-4">CGPA</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => {
                    const isBlocked = u.status === 'DISABLED';
                    return (
                      <tr key={u.userId}>
                        <td className="py-3 pr-4 font-semibold text-slate-900">{u.fullName}</td>
                        <td className="py-3 pr-4 text-slate-600">{u.email}</td>
                        <td className="py-3 pr-4 text-xs text-slate-600">
                          {u.department ?? u.companyName ?? '—'}
                          {u.graduationYear ? ` • ${u.graduationYear}` : ''}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs text-slate-700">
                          {u.cgpa !== undefined ? u.cgpa.toFixed(2) : '—'}
                        </td>
                        <td className="py-3 pr-4">
                          <StatusPill status={u.status === 'ACTIVE' ? 'PUBLISHED' : 'REJECTED'} />
                          <span className="ml-1.5 text-[11px] font-semibold text-slate-500">
                            {isBlocked ? 'BLOCKED' : 'ACTIVE'}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <Button
                            variant={isBlocked ? 'secondary' : 'danger'}
                            onClick={() =>
                              setPendingToggle({
                                userId: u.userId,
                                fullName: u.fullName,
                                nextStatus: isBlocked ? 'ACTIVE' : 'DISABLED'
                              })
                            }
                          >
                            {isBlocked ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Unblock
                              </>
                            ) : (
                              <>
                                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                Block
                              </>
                            )}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
        <CursorPagination
          page={pagination.page}
          hasPrevious={pagination.hasPrevious}
          hasNext={Boolean(usersQuery.data?.meta.nextCursor)}
          isLoading={usersQuery.isLoading}
          onPrevious={pagination.previous}
          onNext={() => pagination.next(usersQuery.data?.meta.nextCursor)}
        />

        <ConfirmDialog
          open={Boolean(pendingToggle)}
          title={
            pendingToggle?.nextStatus === 'DISABLED' ? 'Block User Account?' : 'Unblock User Account?'
          }
          description={
            pendingToggle?.nextStatus === 'DISABLED'
              ? `${pendingToggle.fullName} will be immediately blocked from signing in or submitting applications.`
              : `Restore active access for ${pendingToggle?.fullName ?? 'this user'}.`
          }
          confirmLabel={pendingToggle?.nextStatus === 'DISABLED' ? 'Block Account' : 'Unblock Account'}
          onCancel={() => setPendingToggle(null)}
          onConfirm={() => {
            if (pendingToggle) {
              statusMutation.mutate({
                userId: pendingToggle.userId,
                status: pendingToggle.nextStatus
              });
            }
          }}
        />
      </div>
    </RoleGuard>
  );
}
