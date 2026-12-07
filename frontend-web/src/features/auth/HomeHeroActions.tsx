'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getDashboardPathForRole, useOptionalAuth } from './AuthContext';

export function HomeHeroActions() {
  const auth = useOptionalAuth();
  const user = auth?.user;

  if (user) {
    return (
      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          href={getDashboardPathForRole(user.role)}
          className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-indigo-700 shadow-xs transition hover:bg-indigo-50"
        >
          Open My Dashboard ({user.role})
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-6 flex flex-wrap gap-3">
      <Link
        href="/login"
        className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-indigo-700 shadow-xs transition hover:bg-indigo-50"
      >
        Sign in with Email OTP
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
      <Link
        href="/signup"
        className="inline-flex items-center gap-2 rounded-xl border border-white/40 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20"
      >
        Student Registration
      </Link>
    </div>
  );
}
