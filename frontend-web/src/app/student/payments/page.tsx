'use client';

import { RoleGuard } from '@/components/RoleGuard';
import { RazorpayTestPanel } from '@/features/payments/RazorpayTestPanel';

export default function StudentPaymentsPage() {
  return (
    <RoleGuard allowedRoles={['STUDENT', 'TPO']}>
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h1 className="text-2xl font-bold text-slate-900">
            Subscription Plans &amp; Razorpay Payments
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Upgrade your PlaceTrack workspace with optional premium tracking plans and review your
            complete payment transaction history. Applying to placement drives remains free for all
            students.
          </p>
        </div>
        <RazorpayTestPanel />
      </div>
    </RoleGuard>
  );
}
