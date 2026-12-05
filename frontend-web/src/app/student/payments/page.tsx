'use client';

import { RoleGuard } from '@/components/RoleGuard';
import { RazorpayTestPanel } from '@/features/payments/RazorpayTestPanel';

export default function StudentPaymentsPage() {
  return (
    <RoleGuard allowedRoles={['STUDENT', 'TPO']}>
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">Razorpay Test-Mode Simulation</h1>
        <RazorpayTestPanel />
      </div>
    </RoleGuard>
  );
}
