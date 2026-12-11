'use client';

import { Bell, Check } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { CursorPagination } from '@/components/ui/CursorPagination';
import { useFeedback } from '@/components/ui/Feedback';
import { Button, Card, EmptyState, SkeletonCard } from '@/components/ui/primitives';
import { useCursorPagination } from '@/hooks/useCursorPagination';
import type { NotificationItem } from '@/types/api';

export default function NotificationsPage() {
  const { idToken } = useAuth();
  const queryClient = useQueryClient();
  const { showFeedback } = useFeedback();
  const pagination = useCursorPagination();

  const { data, isLoading } = useQuery({
    queryKey: ['notifications', pagination.cursor],
    enabled: Boolean(idToken),
    queryFn: () => {
      const params = new URLSearchParams({ limit: '30' });
      if (pagination.cursor) params.set('cursor', pagination.cursor);
      return apiRequest<NotificationItem[]>(`/notifications?${params.toString()}`, { token: idToken });
    }
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/notifications/${id}/read`, { method: 'PATCH', token: idToken }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      showFeedback({ type: 'success', message: 'Notification marked as read.' });
    }
  });

  return (
    <RoleGuard allowedRoles={['STUDENT', 'RECRUITER', 'TPO']}>
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <Bell className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Notification Center</h1>
            <p className="text-xs text-slate-600">Application, round, and offer updates in real time.</p>
          </div>
        </div>
        {isLoading ? (
          <SkeletonCard />
        ) : !data?.data.length ? (
          <EmptyState title="All caught up" description="No notifications yet." />
        ) : (
          <div className="space-y-3">
            {data.data.map((n) => (
              <Card
                key={n.notificationId}
                className={`flex items-start justify-between gap-4 ${
                  n.read ? 'opacity-75' : 'border-indigo-200 bg-indigo-50/30'
                }`}
              >
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">{n.title}</h2>
                  <p className="mt-1 text-sm text-slate-600">{n.message}</p>
                  <p className="mt-1 text-xs text-slate-400">{new Date(n.createdAt).toLocaleString()}</p>
                </div>
                {!n.read && (
                  <Button variant="secondary" onClick={() => markReadMutation.mutate(n.notificationId)}>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Mark read
                  </Button>
                )}
              </Card>
            ))}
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
      </div>
    </RoleGuard>
  );
}
