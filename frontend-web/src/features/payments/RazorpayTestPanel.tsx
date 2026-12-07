'use client';

import React, { useState } from 'react';
import Script from 'next/script';
import { CreditCard, RefreshCcw, ShieldAlert } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import type { PaymentOrder } from '@/types/api';
import { useFeedback } from '@/components/ui/Feedback';
import { Button, Card, ErrorBanner, StatusPill } from '@/components/ui/primitives';

interface RazorpayCheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (event: string, cb: (res: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckoutInstance;
  }
}

export function RazorpayTestPanel() {
  const { idToken, user } = useAuth();
  const { showFeedback } = useFeedback();
  const [order, setOrder] = useState<(PaymentOrder & { razorpayKeyId?: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const createBackendOrder = async () => {
    const res = await apiRequest<PaymentOrder & { razorpayKeyId?: string }>('/payments/orders', {
      method: 'POST',
      token: idToken,
      headers: { 'Idempotency-Key': `web-${Date.now()}` },
      body: {
        amountPaise: 10000,
        currency: 'INR',
        purpose: 'MOCK_PORTAL_VERIFICATION_DEPOSIT'
      }
    });
    setOrder(res.data);
    return res.data;
  };

  const payWithRazorpayCheckout = async () => {
    if (!idToken) return;
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const createdOrder = await createBackendOrder();

      if (typeof window === 'undefined' || !window.Razorpay || !createdOrder.razorpayKeyId) {
        showFeedback({
          type: 'info',
          message: 'Test order created. Checkout script still loading or key missing — retry Checkout.'
        });
        return;
      }

      const razorpayPopup = new window.Razorpay({
        key: createdOrder.razorpayKeyId,
        amount: createdOrder.amountPaise,
        currency: createdOrder.currency,
        name: 'PlaceTrack',
        description: 'Verification Deposit (Test Mode)',
        order_id: createdOrder.orderId,
        prefill: {
          name: user?.fullName ?? 'Student',
          email: user?.email ?? ''
        },
        theme: { color: '#4f46e5' },
        handler: async (payment: RazorpayCheckoutResponse) => {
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
            setOrder(verified.data);
            setSuccessMsg('Payment signature verified! Order marked PAID.');
            showFeedback({ type: 'success', message: 'Razorpay test payment verified (PAID).' });
          } catch (verifyErr) {
            const msg =
              verifyErr instanceof ApiClientError
                ? verifyErr.message
                : 'Signature verification failed.';
            setError(msg);
            showFeedback({ type: 'error', message: msg });
          } finally {
            setBusy(false);
          }
        },
        modal: {
          ondismiss: () => {
            setBusy(false);
            showFeedback({ type: 'info', message: 'Razorpay Checkout closed before completion.' });
          }
        }
      });

      razorpayPopup.on('payment.failed', (failureRes) => {
        const desc = failureRes.error?.description ?? 'Razorpay test payment failed.';
        setError(desc);
        setOrder((curr) => (curr ? { ...curr, status: 'FAILED' } : curr));
        showFeedback({ type: 'error', message: desc });
        setBusy(false);
      });

      razorpayPopup.open();
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to create Razorpay test order.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const createOrderOnly = async () => {
    if (!idToken) return;
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const created = await createBackendOrder();
      showFeedback({ type: 'success', message: `Created Razorpay test order ${created.orderId}.` });
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to create Razorpay test order.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const simulateInvalidSignatureFailure = async () => {
    if (!idToken || !order) return;
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      await apiRequest('/payments/verify', {
        method: 'POST',
        token: idToken,
        body: {
          orderId: order.orderId,
          paymentId: 'pay_test_tampered',
          signature: '00000000000000000000000000000000',
          amountPaise: order.amountPaise,
          currency: 'INR'
        }
      });
    } catch (err) {
      setOrder({ ...order, status: 'FAILED' });
      const msg =
        err instanceof ApiClientError
          ? `Expected failure recorded: ${err.message}`
          : 'Verification failed.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const requestRefund = async () => {
    if (!idToken || !order) return;
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await apiRequest<PaymentOrder>('/payments/refunds', {
        method: 'POST',
        token: idToken,
        body: { orderId: order.orderId, reason: 'Assessment refund simulation' }
      });
      setOrder(res.data);
      setSuccessMsg('Test refund processed successfully.');
      showFeedback({ type: 'success', message: 'Razorpay test refund completed.' });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Refund failed.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
              RAZORPAY TEST MODE ONLY
            </span>
            <h2 className="mt-2 text-lg font-semibold text-slate-900">
              Optional Verification Deposit Simulation (₹100.00 INR)
            </h2>
            <p className="text-sm text-slate-600">
              Creates a server-side Razorpay test order, launches Razorpay Checkout, verifies HMAC
              signatures, simulates failure, and triggers refunds.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={payWithRazorpayCheckout} disabled={busy}>
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              Pay with Razorpay (Test)
            </Button>
            <Button variant="secondary" onClick={createOrderOnly} disabled={busy}>
              Create Order Only
            </Button>
          </div>
        </div>

        {error && <ErrorBanner message={error} />}
        {successMsg && (
          <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            {successMsg}
          </p>
        )}

        {order && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-slate-700">Order: {order.orderId}</span>
              <StatusPill status={order.status} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={simulateInvalidSignatureFailure} disabled={busy}>
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                Simulate Signature Failure
              </Button>
              <Button variant="danger" onClick={requestRefund} disabled={busy || order.status !== 'PAID'}>
                <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Request Test Refund
              </Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
