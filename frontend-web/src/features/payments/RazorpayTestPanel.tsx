'use client';

import React, { useState } from 'react';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import type { PaymentOrder } from '@/types/api';
import { Button, Card, ErrorBanner, StatusPill } from '@/components/ui/primitives';

export function RazorpayTestPanel() {
  const { idToken } = useAuth();
  const [order, setOrder] = useState<PaymentOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const createOrder = async () => {
    if (!idToken) return;
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<PaymentOrder>('/payments/orders', {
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
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to create Razorpay test order.');
    } finally {
      setBusy(false);
    }
  };

  const simulateInvalidSignatureFailure = async () => {
    if (!idToken || !order) return;
    setError(null);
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
      setError(err instanceof ApiClientError ? `Expected failure recorded: ${err.message}` : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const requestRefund = async () => {
    if (!idToken || !order) return;
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<PaymentOrder>('/payments/refunds', {
        method: 'POST',
        token: idToken,
        body: { orderId: order.orderId, reason: 'Assessment refund simulation' }
      });
      setOrder(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Refund failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
            RAZORPAY TEST MODE ONLY
          </span>
          <h2 className="mt-2 text-lg font-semibold text-slate-900">
            Optional Verification Deposit Simulation (₹100.00 INR)
          </h2>
          <p className="text-sm text-slate-600">
            Isolated assessment demo for order creation, invalid-signature failure handling, and refunds.
          </p>
        </div>
        <Button onClick={createOrder} disabled={busy}>
          Create Test Order
        </Button>
      </div>

      {error && <ErrorBanner message={error} />}

      {order && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-slate-700">Order: {order.orderId}</span>
            <StatusPill status={order.status} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={simulateInvalidSignatureFailure} disabled={busy}>
              Simulate Signature Failure
            </Button>
            <Button variant="danger" onClick={requestRefund} disabled={busy || order.status !== 'PAID'}>
              Request Test Refund
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
