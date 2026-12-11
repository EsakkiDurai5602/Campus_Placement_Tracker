'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { CursorPagination } from '@/components/ui/CursorPagination';
import { Button, Card, ErrorBanner, SkeletonCard } from '@/components/ui/primitives';
import { useCursorPagination } from '@/hooks/useCursorPagination';
import type { AuditEvent } from '@/types/api';

export default function TpoAuditPage() {
  const { idToken } = useAuth();
  const queryClient = useQueryClient();
  const pagination = useCursorPagination();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'RECRUITER' | 'TPO'>('RECRUITER');
  const [companyName, setCompanyName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const auditQuery = useQuery({
    queryKey: ['audit', pagination.cursor],
    enabled: Boolean(idToken),
    queryFn: () => {
      const params = new URLSearchParams({ limit: '30' });
      if (pagination.cursor) params.set('cursor', pagination.cursor);
      return apiRequest<AuditEvent[]>(`/audit?${params.toString()}`, { token: idToken });
    }
  });

  const provisionMutation = useMutation({
    mutationFn: () =>
      apiRequest('/users/provision', {
        method: 'POST',
        token: idToken,
        body: {
          email,
          fullName,
          role,
          ...(companyName.trim() ? { companyName: companyName.trim() } : {})
        }
      }),
    onSuccess: () => {
      setEmail('');
      setFullName('');
      setCompanyName('');
      pagination.reset();
      void queryClient.invalidateQueries({ queryKey: ['audit'] });
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Provisioning failed.')
  });

  return (
    <RoleGuard allowedRoles={['TPO']}>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Staff Provisioning &amp; Audit Trail</h1>
        {error && <ErrorBanner message={error} />}

        <Card>
          <h2 className="text-base font-semibold text-slate-900">Provision Recruiter or TPO User</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              provisionMutation.mutate();
            }}
            className="mt-4 grid gap-3 sm:grid-cols-4"
          >
            <input
              required
              type="email"
              placeholder="hr@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'RECRUITER' | 'TPO')}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="RECRUITER">RECRUITER</option>
              <option value="TPO">TPO</option>
            </select>
            <input
              placeholder="Company (if Recruiter)"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="sm:col-span-4">
              <Button type="submit" disabled={provisionMutation.isPending}>
                {provisionMutation.isPending ? 'Provisioning...' : 'Provision Account'}
              </Button>
            </div>
          </form>
        </Card>

        <Card>
          <h2 className="text-base font-semibold text-slate-900">Immutable DynamoDB Audit Events</h2>
          {auditQuery.isLoading ? (
            <SkeletonCard />
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Timestamp</th>
                    <th className="py-2 pr-3">Actor</th>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3">Entity</th>
                    <th className="py-2">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(auditQuery.data?.data ?? []).map((evt) => (
                    <tr key={evt.eventId}>
                      <td className="py-2 pr-3 text-slate-600">{new Date(evt.timestamp).toLocaleString()}</td>
                      <td className="py-2 pr-3 font-mono">{evt.actorRole} ({evt.actorUserId.slice(0, 8)})</td>
                      <td className="py-2 pr-3 font-semibold text-slate-900">{evt.action}</td>
                      <td className="py-2 pr-3 font-mono">{evt.entityType}#{evt.entityId.slice(0, 8)}</td>
                      <td className="py-2">{evt.outcome}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <CursorPagination
          page={pagination.page}
          hasPrevious={pagination.hasPrevious}
          hasNext={Boolean(auditQuery.data?.meta.nextCursor)}
          isLoading={auditQuery.isLoading}
          onPrevious={pagination.previous}
          onNext={() => pagination.next(auditQuery.data?.meta.nextCursor)}
        />
      </div>
    </RoleGuard>
  );
}
