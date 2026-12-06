import Link from 'next/link';
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  FileCheck2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wifi
} from 'lucide-react';
import { Card } from '@/components/ui/primitives';

export default function HomePage() {
  return (
    <div className="space-y-8 py-4">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-700 via-indigo-600 to-violet-700 px-6 py-12 text-white shadow-md sm:px-10">
        <div className="relative z-10 max-w-3xl">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Campus Placement Tracker SaaS • Serverless AWS
          </p>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
            Streamlined placement drives, real-time tracking, and verified offers.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-indigo-100 sm:text-base">
            Unified workspace for Training &amp; Placement Officers, Students, and Recruiters with
            passwordless Cognito Email OTP, live WebSocket status updates, private S3 resumes, and
            Android offline SQLite sync.
          </p>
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
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-3 text-base font-bold text-slate-900">Email OTP &amp; RBAC</h2>
          <p className="mt-1 text-sm text-slate-600">
            Server-enforced Student, Recruiter, and TPO permissions backed by Cognito and DynamoDB audit logs.
          </p>
        </Card>
        <Card>
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Wifi className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-3 text-base font-bold text-slate-900">Real-Time Status Sync</h2>
          <p className="mt-1 text-sm text-slate-600">
            Shortlists, interview rounds, and offer letters update immediately over API Gateway WebSockets.
          </p>
        </Card>
        <Card>
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
            <FileCheck2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-3 text-base font-bold text-slate-900">Private S3 Documents</h2>
          <p className="mt-1 text-sm text-slate-600">
            Magic-byte validated 5 MB PDF/JPG/PNG uploads with short-lived pre-signed download URLs.
          </p>
        </Card>
        <Card>
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-3 text-base font-bold text-slate-900">Android Offline Outbox</h2>
          <p className="mt-1 text-sm text-slate-600">
            Expo SQLite caching and deterministic FIFO outbox sync replay once mobile connectivity returns.
          </p>
        </Card>
      </section>

      <Card className="bg-slate-900 text-white hover:shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
              <Briefcase className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold">How Role Routing Works</h2>
              <p className="text-xs text-slate-300">
                Sign in once with Email OTP — PlaceTrack routes Students, Recruiters, and TPOs automatically.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Student Portal
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" /> Recruiter Shortlisting
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-violet-400" /> TPO Analytics &amp; Audit
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
