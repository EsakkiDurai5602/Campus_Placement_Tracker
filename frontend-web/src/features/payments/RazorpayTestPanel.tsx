'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  History,
  RefreshCcw,
  ShieldAlert,
  Sparkles,
  XCircle
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import type { PaymentOrder, PaymentStatus, SubscriptionPlan, SubscriptionRecord } from '@/types/api';
import { ModalDialog, useFeedback } from '@/components/ui/Feedback';
import { CursorPagination } from '@/components/ui/CursorPagination';
import { Button, Card, EmptyState, ErrorBanner, SkeletonCard, StatusPill } from '@/components/ui/primitives';
import { useCursorPagination } from '@/hooks/useCursorPagination';

interface RazorpayCheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (event: string, cb: (res: { error?: { description?: string; metadata?: { payment_id?: string } } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckoutInstance;
  }
}

type OutcomeState =
  | { type: 'SUCCESS'; title: string; message: string; order: PaymentOrder }
  | { type: 'FAILED'; title: string; message: string; order?: PaymentOrder }
  | { type: 'CANCELLED'; title: string; message: string; order?: PaymentOrder };

function formatInr(amountPaise: number): string {
  return `₹${(amountPaise / 100).toFixed(2)}`;
}

export function RazorpayTestPanel() {
  const { idToken, user } = useAuth();
  const queryClient = useQueryClient();
  const { showFeedback } = useFeedback();

  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [confirmPlan, setConfirmPlan] = useState<SubscriptionPlan | null>(null);
  const [latestOrder, setLatestOrder] = useState<PaymentOrder | null>(null);
  const [outcome, setOutcome] = useState<OutcomeState | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const pagination = useCursorPagination();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const plansQuery = useQuery({
    queryKey: ['subscriptions', 'plans'],
    enabled: Boolean(idToken),
    queryFn: () =>
      apiRequest<{ mode: 'TEST'; notice: string; plans: SubscriptionPlan[] }>(
        '/subscriptions/plans',
        { token: idToken }
      )
  });

  const currentSubQuery = useQuery({
    queryKey: ['subscriptions', 'current'],
    enabled: Boolean(idToken),
    queryFn: () =>
      apiRequest<SubscriptionRecord | null>('/subscriptions/current', { token: idToken })
  });

  const historyQuery = useQuery({
    queryKey: ['payments', 'history', statusFilter, pagination.cursor],
    enabled: Boolean(idToken),
    queryFn: () => {
      const params = new URLSearchParams({ limit: '10' });
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (pagination.cursor) params.set('cursor', pagination.cursor);
      return apiRequest<PaymentOrder[]>(`/payments/history?${params.toString()}`, {
        token: idToken
      });
    }
  });

  const refreshPaymentData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['subscriptions', 'current'] }),
      queryClient.invalidateQueries({ queryKey: ['payments', 'history'] })
    ]);
  };

  const handleConfirmAndPay = async (plan: SubscriptionPlan) => {
    if (!idToken) return;
    setError(null);
    setOutcome(null);
    setBusy(true);

    try {
      const res = await apiRequest<PaymentOrder>('/payments/create-order', {
        method: 'POST',
        token: idToken,
        headers: { 'Idempotency-Key': `sub-${plan.planId}-${Date.now()}` },
        body: { planId: plan.planId, currency: 'INR' }
      });
      const createdOrder = res.data;
      setLatestOrder(createdOrder);
      setConfirmPlan(null);

      if (typeof window === 'undefined' || !window.Razorpay || !createdOrder.razorpayKeyId) {
        setError('Razorpay Checkout script is still loading. Please retry in a second.');
        setBusy(false);
        return;
      }

      let attemptSettled = false;

      const razorpayPopup = new window.Razorpay({
        key: createdOrder.razorpayKeyId,
        amount: createdOrder.amountPaise,
        currency: createdOrder.currency,
        name: 'PlaceTrack (TEST MODE)',
        description: `${plan.name} (${plan.durationDays} days)`,
        order_id: createdOrder.orderId,
        prefill: {
          name: user?.fullName ?? 'Student',
          email: user?.email ?? ''
        },
        theme: { color: '#4f46e5' },
        handler: async (payment: RazorpayCheckoutResponse) => {
          attemptSettled = true;
          setBusy(true);
          try {
            const verified = await apiRequest<PaymentOrder>('/payments/verify', {
              method: 'POST',
              token: idToken,
              body: {
                orderId: payment.razorpay_order_id,
                paymentId: payment.razorpay_payment_id,
                signature: payment.razorpay_signature,
                amountPaise: createdOrder.amountPaise,
                currency: createdOrder.currency
              }
            });
            setLatestOrder(verified.data);
            setOutcome({
              type: 'SUCCESS',
              title: 'Payment Successful',
              message: 'Your subscription has been activated successfully.',
              order: verified.data
            });
            showFeedback({
              type: 'success',
              message: 'Payment verified! Subscription activated successfully.'
            });
            await refreshPaymentData();
          } catch (verifyErr) {
            const msg =
              verifyErr instanceof ApiClientError
                ? verifyErr.message
                : 'Signature verification failed.';
            setOutcome({
              type: 'FAILED',
              title: 'Payment Failed',
              message:
                'Your payment could not be completed. No subscription has been activated. You can try again.'
            });
            setError(msg);
            showFeedback({ type: 'error', message: msg });
            await refreshPaymentData();
          } finally {
            setBusy(false);
          }
        },
        modal: {
          ondismiss: async () => {
            if (attemptSettled) {
              setBusy(false);
              return;
            }
            try {
              const cancelled = await apiRequest<PaymentOrder>('/payments/cancel', {
                method: 'POST',
                token: idToken,
                body: {
                  orderId: createdOrder.orderId,
                  status: 'CANCELLED',
                  reason: 'User closed Razorpay Checkout modal.'
                }
              });
              setLatestOrder(cancelled.data);
              setOutcome({
                type: 'CANCELLED',
                title: 'Payment Cancelled',
                message: 'Your payment was cancelled. You can retry whenever you are ready.',
                order: cancelled.data
              });
              showFeedback({ type: 'info', message: 'Payment cancelled. Order recorded.' });
              await refreshPaymentData();
            } catch {
              // Best effort cancel sync
            } finally {
              setBusy(false);
            }
          }
        }
      });

      razorpayPopup.on('payment.failed', async (failureRes) => {
        attemptSettled = true;
        const desc = failureRes.error?.description ?? 'Razorpay test payment failed.';
        try {
          const failed = await apiRequest<PaymentOrder>('/payments/cancel', {
            method: 'POST',
            token: idToken,
            body: {
              orderId: createdOrder.orderId,
              status: 'FAILED',
              reason: desc,
              ...(failureRes.error?.metadata?.payment_id
                ? { paymentId: failureRes.error.metadata.payment_id }
                : {})
            }
          });
          setLatestOrder(failed.data);
        } catch {
          // Best effort fail log
        }
        setOutcome({
          type: 'FAILED',
          title: 'Payment Failed',
          message:
            'Your payment could not be completed. No subscription has been activated. You can try again.'
        });
        setError(desc);
        showFeedback({ type: 'error', message: desc });
        await refreshPaymentData();
        setBusy(false);
      });

      razorpayPopup.open();
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to create Razorpay test order.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
      setBusy(false);
    }
  };

  const simulateSignatureTamperTest = async () => {
    if (!idToken || !selectedPlan) return;
    setError(null);
    setOutcome(null);
    setBusy(true);
    try {
      const created = await apiRequest<PaymentOrder>('/payments/create-order', {
        method: 'POST',
        token: idToken,
        headers: { 'Idempotency-Key': `tamper-${Date.now()}` },
        body: { planId: selectedPlan.planId, currency: 'INR' }
      });
      setLatestOrder(created.data);

      await apiRequest('/payments/verify', {
        method: 'POST',
        token: idToken,
        body: {
          orderId: created.data.orderId,
          paymentId: 'pay_test_tampered',
          signature: '00000000000000000000000000000000',
          amountPaise: created.data.amountPaise,
          currency: 'INR'
        }
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Payment signature verification failed.';
      setOutcome({
        type: 'FAILED',
        title: 'Payment Failed',
        message:
          'Your payment could not be completed. No subscription has been activated. You can try again.'
      });
      setError(`Backend rejected tampered signature: ${msg}`);
      showFeedback({ type: 'error', message: 'Signature rejected (401). Subscription unchanged.' });
      await refreshPaymentData();
    } finally {
      setBusy(false);
    }
  };

  const requestRefund = async (orderId: string) => {
    if (!idToken) return;
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<PaymentOrder>('/payments/refunds', {
        method: 'POST',
        token: idToken,
        body: { orderId, reason: 'Assessment test refund' }
      });
      setLatestOrder(res.data);
      showFeedback({ type: 'success', message: 'Test refund processed.' });
      await refreshPaymentData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Refund failed.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const plans = plansQuery.data?.data.plans ?? [];
  const notice =
    plansQuery.data?.data.notice ??
    'Test Mode: No real money will be deducted. This payment is only for testing the application.';
  const activeSub = currentSubQuery.data?.data;
  const activePlan = selectedPlan ?? plans[0] ?? null;

  return (
    <>
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />

      <div className="space-y-6">
        {/* Mandatory Test Mode Notice */}
        <div
          role="note"
          className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <p className="font-bold uppercase tracking-wide text-amber-900">
              Razorpay Test Mode Active
            </p>
            <p className="mt-0.5 text-amber-900">{notice}</p>
          </div>
        </div>

        {/* Current Subscription Status */}
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <Award className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Current Subscription
                </p>
                {currentSubQuery.isLoading ? (
                  <p className="mt-1 text-sm text-slate-500">Loading subscription...</p>
                ) : activeSub ? (
                  <>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-slate-900">{activeSub.planName}</h2>
                      <StatusPill status={activeSub.status} />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      Activated: <strong>{new Date(activeSub.activatedAt).toLocaleString()}</strong>{' '}
                      • Expires: <strong>{new Date(activeSub.expiresAt).toLocaleString()}</strong>
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="mt-0.5 text-lg font-bold text-slate-900">
                      Free Student Plan (No Paid Subscription Active)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Choose a test-mode plan below to verify end-to-end subscription activation.
                    </p>
                  </>
                )}
              </div>
            </div>
            {latestOrder && (latestOrder.status === 'SUCCESS' || latestOrder.status === 'PAID') && (
              <Button variant="danger" onClick={() => void requestRefund(latestOrder.orderId)} disabled={busy}>
                <RefreshCcw className="h-4 w-4" aria-hidden="true" />
                Refund Latest Payment
              </Button>
            )}
          </div>
        </Card>

        {/* Outcome Screen Banner (Success / Failure / Cancelled) */}
        {outcome && (
          <Card
            className={
              outcome.type === 'SUCCESS'
                ? 'border-emerald-300 bg-emerald-50/70'
                : outcome.type === 'FAILED'
                ? 'border-rose-300 bg-rose-50/70'
                : 'border-slate-300 bg-slate-100/80'
            }
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                {outcome.type === 'SUCCESS' ? (
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" aria-hidden="true" />
                ) : outcome.type === 'FAILED' ? (
                  <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-rose-700" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-slate-700" aria-hidden="true" />
                )}
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{outcome.title}</h2>
                  <p className="mt-0.5 text-sm text-slate-700">{outcome.message}</p>
                  {outcome.order?.transactionId && (
                    <p className="mt-2 font-mono text-xs text-slate-600">
                      Txn: {outcome.order.transactionId} • Order: {outcome.order.orderId}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {outcome.order && (
                  <Link
                    href={`/student/payments/${encodeURIComponent(outcome.order.transactionId ?? outcome.order.orderId)}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    View Transaction Details
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
                {outcome.type !== 'SUCCESS' && activePlan && (
                  <Button onClick={() => setConfirmPlan(activePlan)} disabled={busy}>
                    Retry Payment
                  </Button>
                )}
              </div>
            </div>
          </Card>
        )}

        {error && <ErrorBanner message={error} />}

        {/* Subscription Plans Selection */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Subscription Plans (Test Mode)</h2>
              <p className="text-xs text-slate-600">
                Select a plan to review full purchase details before opening Razorpay Checkout.
              </p>
            </div>
            {activePlan && (
              <Button
                variant="secondary"
                onClick={() => {
                  setSelectedPlan(activePlan);
                  void simulateSignatureTamperTest();
                }}
                disabled={busy}
              >
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                Simulate Failed Signature (401 Test)
              </Button>
            )}
          </div>

          {plansQuery.isLoading ? (
            <div className="grid gap-4 md:grid-cols-3">
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              {plans.map((plan) => {
                const isSelected = activePlan?.planId === plan.planId;
                return (
                  <Card
                    key={plan.planId}
                    className={`flex flex-col justify-between gap-4 ${
                      isSelected ? 'border-indigo-400 ring-1 ring-indigo-200' : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          {plan.durationDays} Days
                        </span>
                        <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          TEST MODE
                        </span>
                      </div>
                      <h3 className="mt-3 text-lg font-bold text-slate-900">{plan.name}</h3>
                      <p className="mt-1 text-2xl font-extrabold text-indigo-700">
                        {formatInr(plan.amountPaise)}{' '}
                        <span className="text-xs font-medium text-slate-500">{plan.currency}</span>
                      </p>
                      <p className="mt-2 text-xs text-slate-600">{plan.description}</p>
                      <ul className="mt-4 space-y-1.5 text-xs text-slate-700">
                        {plan.features.map((feat) => (
                          <li key={feat} className="flex items-start gap-1.5">
                            <CheckCircle2
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                              aria-hidden="true"
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <Button
                      className="w-full"
                      onClick={() => {
                        setSelectedPlan(plan);
                        setConfirmPlan(plan);
                      }}
                      disabled={busy}
                    >
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                      {activeSub?.status === 'ACTIVE' ? 'Extend / Upgrade Plan' : 'Subscribe'}
                    </Button>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Plan Confirmation Modal */}
        <ModalDialog
          open={Boolean(confirmPlan)}
          title="Confirm Subscription Checkout (Test Mode)"
          onClose={() => !busy && setConfirmPlan(null)}
        >
          {confirmPlan && (
            <div className="space-y-4 text-sm">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <strong>Test Transaction Notice:</strong> {notice}
              </div>
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Purchasing</span>
                  <span className="font-semibold text-slate-900">
                    PlaceTrack Subscription Plan
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Plan Name</span>
                  <span className="font-semibold text-slate-900">{confirmPlan.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Duration</span>
                  <span className="font-semibold text-slate-900">
                    {confirmPlan.durationDays} days
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm">
                  <span className="font-semibold text-slate-800">Amount Payable</span>
                  <span className="font-bold text-indigo-700">
                    {formatInr(confirmPlan.amountPaise)} {confirmPlan.currency}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Current Payment Status</span>
                  <StatusPill status="CREATED" />
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700">Included Features:</p>
                <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                  {confirmPlan.features.map((f) => (
                    <li key={f}>• {f}</li>
                  ))}
                </ul>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setConfirmPlan(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button onClick={() => void handleConfirmAndPay(confirmPlan)} disabled={busy}>
                  {busy ? 'Opening Checkout...' : 'Proceed to Razorpay Checkout'}
                </Button>
              </div>
            </div>
          )}
        </ModalDialog>

        {/* Payment History Table */}
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-indigo-600" aria-hidden="true" />
              <div>
                <h2 className="text-lg font-bold text-slate-900">Payment History</h2>
                <p className="text-xs text-slate-600">
                  All subscription attempts (Success, Failed, Cancelled, Pending, Refunded), sorted
                  newest first.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'SUCCESS', 'FAILED', 'CANCELLED', 'PENDING', 'CREATED', 'REFUNDED'] as Array<
                'ALL' | PaymentStatus
              >).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    pagination.reset();
                    setStatusFilter(st);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    statusFilter === st
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {historyQuery.isLoading ? (
            <SkeletonCard />
          ) : !historyQuery.data?.data.length ? (
            <EmptyState
              title="No payment transactions yet"
              description="Select a subscription plan above to try a Razorpay Test Mode checkout."
            />
          ) : (
            <div className="space-y-3">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2.5 pr-3">Transaction ID</th>
                      <th className="py-2.5 pr-3">Razorpay Payment ID</th>
                      <th className="py-2.5 pr-3">Order ID</th>
                      <th className="py-2.5 pr-3">Plan</th>
                      <th className="py-2.5 pr-3">Amount</th>
                      <th className="py-2.5 pr-3">Payment Date</th>
                      <th className="py-2.5 pr-3">Method</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyQuery.data.data.map((txn) => {
                      const detailKey = txn.transactionId ?? txn.orderId;
                      return (
                        <tr key={txn.orderId} className="hover:bg-slate-50">
                          <td className="py-3 pr-3 font-mono text-[11px] font-semibold text-slate-800">
                            {txn.transactionId ?? txn.orderId}
                          </td>
                          <td className="py-3 pr-3 font-mono text-[11px] text-slate-600">
                            {txn.paymentId ?? '—'}
                          </td>
                          <td className="py-3 pr-3 font-mono text-[11px] text-slate-600">
                            {txn.orderId}
                          </td>
                          <td className="py-3 pr-3 font-medium text-slate-800">
                            {txn.planName ?? txn.purpose}
                          </td>
                          <td className="py-3 pr-3 font-semibold text-slate-900">
                            {formatInr(txn.amountPaise)}
                          </td>
                          <td className="py-3 pr-3 text-slate-600">
                            {new Date(txn.createdAt).toLocaleString()}
                          </td>
                          <td className="py-3 pr-3 text-slate-600">
                            {txn.paymentMethod ?? '—'}
                          </td>
                          <td className="py-3 pr-3">
                            <StatusPill status={txn.status} />
                          </td>
                          <td className="py-3">
                            <Link
                              href={`/student/payments/${encodeURIComponent(detailKey)}`}
                              className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline"
                            >
                              View Details
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <CursorPagination
            page={pagination.page}
            hasPrevious={pagination.hasPrevious}
            hasNext={Boolean(historyQuery.data?.meta.nextCursor)}
            isLoading={historyQuery.isLoading}
            onPrevious={pagination.previous}
            onNext={() => pagination.next(historyQuery.data?.meta.nextCursor)}
          />
        </Card>
      </div>
    </>
  );
}
