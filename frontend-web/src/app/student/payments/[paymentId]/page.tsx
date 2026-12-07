'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, RefreshCcw } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { useFeedback } from '@/components/ui/Feedback';
import { Button, Card, ErrorBanner, SkeletonCard, StatusPill } from '@/components/ui/primitives';
import type { PaymentOrder } from '@/types/api';

export default function PaymentDetailsPage() {
  const params = useParams<{ paymentId: string }>();
  const { idToken } = useAuth();
  const queryClient = useQueryClient();
  const { showFeedback } = useFeedback();

  const detailQuery = useQuery({
    queryKey: ['payments', 'detail', params.paymentId],
    enabled: Boolean(idToken && params.paymentId),
    queryFn: () =>
      apiRequest<PaymentOrder>(`/payments/${encodeURIComponent(params.paymentId)}`, {
        token: idToken
      })
  });

  const refundMutation = useMutation({
    mutationFn: (orderId: string) =>
      apiRequest<PaymentOrder>('/payments/refunds', {
        method: 'POST',
        token: idToken,
        body: { orderId, reason: 'Transaction details page refund test' }
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      showFeedback({ type: 'success', message: 'Test refund processed.' });
    },
    onError: (err) => {
      showFeedback({
        type: 'error',
        message: err instanceof ApiClientError ? err.message : 'Refund failed.'
      });
    }
  });

  const txn = detailQuery.data?.data;

  return (
    <RoleGuard allowedRoles={['STUDENT', 'TPO']}>
      <div className="mx-auto max-w-3xl space-y-5">
        <Link
          href="/student/payments"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-indigo-700"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Plans &amp; Payment History
        </Link>

        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
          Test Mode: No real money will be deducted. This payment is only for testing the
          application.
        </div>

        {detailQuery.isLoading ? (
          <SkeletonCard />
        ) : detailQuery.error || !txn ? (
          <ErrorBanner
            message={
              detailQuery.error instanceof ApiClientError
                ? detailQuery.error.message
                : 'Transaction not found or you do not have permission to view it.'
            }
          />
        ) : (
          <Card className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Transaction Receipt (Test Mode)
                </p>
                <h1 className="mt-1 text-xl font-bold text-slate-900">
                  {txn.planName ?? txn.purpose}
                </h1>
              </div>
              <StatusPill status={txn.status} />
            </div>

            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-slate-500">Internal Transaction ID</dt>
                <dd className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
                  {txn.transactionId ?? txn.orderId}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Razorpay Order ID</dt>
                <dd className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
                  {txn.orderId}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Razorpay Payment ID</dt>
                <dd className="mt-0.5 font-mono text-xs text-slate-800">
                  {txn.paymentId ?? 'Not available'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Subscription Plan</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {txn.planName ?? txn.purpose}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Amount &amp; Currency</dt>
                <dd className="mt-0.5 font-bold text-slate-900">
                  ₹{(txn.amountPaise / 100).toFixed(2)} {txn.currency}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Payment Method</dt>
                <dd className="mt-0.5 font-medium text-slate-800">
                  {txn.paymentMethod ?? 'Not available'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Created At</dt>
                <dd className="mt-0.5 text-slate-800">
                  {new Date(txn.createdAt).toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Last Updated</dt>
                <dd className="mt-0.5 text-slate-800">
                  {new Date(txn.updatedAt ?? txn.createdAt).toLocaleString()}
                </dd>
              </div>
              {txn.activatedAt && (
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    Subscription Activation Date
                  </dt>
                  <dd className="mt-0.5 font-medium text-emerald-700">
                    {new Date(txn.activatedAt).toLocaleString()}
                  </dd>
                </div>
              )}
              {txn.expiresAt && (
                <div>
                  <dt className="text-xs font-medium text-slate-500">Subscription Expiry Date</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {new Date(txn.expiresAt).toLocaleString()}
                  </dd>
                </div>
              )}
              {txn.failureReason && (
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium text-rose-600">Failure / Cancel Reason</dt>
                  <dd className="mt-0.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {txn.failureReason}
                  </dd>
                </div>
              )}
              {txn.refundId && (
                <div>
                  <dt className="text-xs font-medium text-slate-500">Razorpay Refund ID</dt>
                  <dd className="mt-0.5 font-mono text-xs text-slate-800">{txn.refundId}</dd>
                </div>
              )}
            </dl>

            <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
              {(txn.status === 'SUCCESS' || txn.status === 'PAID') && txn.paymentId && (
                <Button
                  variant="danger"
                  onClick={() => refundMutation.mutate(txn.orderId)}
                  disabled={refundMutation.isPending}
                >
                  <RefreshCcw className="h-4 w-4" aria-hidden="true" />
                  Request Test Refund
                </Button>
              )}
              {(txn.status === 'FAILED' || txn.status === 'CANCELLED') && (
                <Link
                  href="/student/payments"
                  className="inline-flex items-center rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Retry Payment
                </Link>
              )}
            </div>
          </Card>
        )}
      </div>
    </RoleGuard>
  );
}
