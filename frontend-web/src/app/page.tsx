import Link from 'next/link';
import { ShieldCheck, Sparkles, Wifi, FileCheck2 } from 'lucide-react';
import { Card } from '@/components/ui/primitives';

export default function HomePage() {
  return (
    <div className="space-y-10 py-6">
      <section className="rounded-2xl bg-gradient-to-br from-indigo-700 via-indigo-600 to-violet-700 px-6 py-12 text-white shadow-sm sm:px-10">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Campus Placement Tracker SaaS (Problem A)
        </p>
        <h1 className="mt-4 max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
          Streamlined placement drives, live application tracking, and verified offers.
        </h1>
        <p className="mt-3 max-w-2xl text-sm text-indigo-100 sm:text-base">
          Built for Training &amp; Placement Officers, Students, and Recruiters on a serverless AWS
          architecture with passwordless Email OTP, real-time WebSocket updates, and private S3 documents.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            Sign in with Email OTP
          </Link>
          <Link
            href="/signup"
            className="rounded-lg border border-white/40 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
          >
            Student Registration
          </Link>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <Card>
          <ShieldCheck className="h-6 w-6 text-indigo-600" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold">Cognito Email OTP &amp; RBAC</h2>
          <p className="mt-1 text-sm text-slate-600">
            Role-enforced access for Students, Recruiters, and TPO staff with immutable DynamoDB audit logs.
          </p>
        </Card>
        <Card>
          <Wifi className="h-6 w-6 text-indigo-600" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold">Real-Time Status Sync</h2>
          <p className="mt-1 text-sm text-slate-600">
            Shortlists, interview schedules, and offers appear immediately via API Gateway WebSockets.
          </p>
        </Card>
        <Card>
          <FileCheck2 className="h-6 w-6 text-indigo-600" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold">Private S3 Documents</h2>
          <p className="mt-1 text-sm text-slate-600">
            Validated 5 MB PDF/JPG/PNG uploads and short-lived pre-signed download URLs.
          </p>
        </Card>
      </section>
    </div>
  );
}
