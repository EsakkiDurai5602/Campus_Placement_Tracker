'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Calendar, GraduationCap, Layers, MapPin, Search } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { Card, EmptyState, ErrorBanner, SkeletonCard, StatusPill } from '@/components/ui/primitives';
import type { PlacementDrive } from '@/types/api';

export default function StudentDrivesPage() {
  const { idToken } = useAuth();
  const [companyPrefix, setCompanyPrefix] = useState('');
  const [department, setDepartment] = useState('');
  const [cursor, setCursor] = useState<string | undefined>(undefined);

  const { data, isLoading, error } = useQuery({
    queryKey: ['drives', 'student', companyPrefix, department, cursor],
    enabled: Boolean(idToken),
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '15' });
      if (companyPrefix.trim()) params.set('companyPrefix', companyPrefix.trim());
      if (department) params.set('department', department);
      if (cursor) params.set('cursor', cursor);
      return apiRequest<PlacementDrive[]>(`/drives?${params.toString()}`, { token: idToken });
    }
  });

  return (
    <RoleGuard allowedRoles={['STUDENT']}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
              Student Placement Feed
            </div>
            <h1 className="mt-1.5 text-2xl font-bold text-slate-900">Published Placement Drives</h1>
            <p className="text-sm text-slate-600">
              Browse open drives, verify eligibility criteria, and submit your application.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                aria-label="Search company prefix"
                placeholder="Company prefix..."
                value={companyPrefix}
                onChange={(e) => {
                  setCursor(undefined);
                  setCompanyPrefix(e.target.value);
                }}
                className="rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <select
              aria-label="Filter by department"
              value={department}
              onChange={(e) => {
                setCursor(undefined);
                setDepartment(e.target.value);
              }}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            >
              <option value="">All Departments</option>
              <option value="CSE">CSE</option>
              <option value="ECE">ECE</option>
              <option value="IT">IT</option>
              <option value="EEE">EEE</option>
              <option value="MECH">MECH</option>
            </select>
          </div>
        </div>

        {error && (
          <ErrorBanner message={error instanceof ApiClientError ? error.message : 'Failed to load drives.'} />
        )}

        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : !data?.data.length ? (
          <EmptyState
            title="No matching placement drives"
            description="Adjust your company prefix or department filter to see available drives."
          />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.data.map((drive) => (
                <Card key={drive.driveId} className="flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-sm font-extrabold text-indigo-700">
                          {drive.companyName.slice(0, 2).toUpperCase()}
                        </span>
                        <div>
                          <h2 className="text-base font-bold text-slate-900">{drive.companyName}</h2>
                          <p className="text-sm font-semibold text-indigo-600">{drive.roleTitle}</p>
                        </div>
                      </div>
                      <StatusPill status={drive.status} />
                    </div>
                    <p className="mt-3 line-clamp-2 text-sm text-slate-600">{drive.description}</p>
                    <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                      <p className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        {drive.locations.join(', ')}
                      </p>
                      <p className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-slate-400" />
                        Closes {new Date(drive.closeAt).toLocaleDateString()}
                      </p>
                      <p className="flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-slate-400" />
                        Min CGPA <strong>{drive.eligibility.minCgpa}</strong> •{' '}
                        {drive.eligibility.allowedDepartments.join(', ')}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/student/drives/${drive.driveId}`}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
                  >
                    View &amp; Apply
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Card>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              {cursor && (
                <button
                  type="button"
                  onClick={() => setCursor(undefined)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
                >
                  First Page
                </button>
              )}
              {data.meta.nextCursor && (
                <button
                  type="button"
                  onClick={() => setCursor(data.meta.nextCursor)}
                  className="rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-medium text-white"
                >
                  Next Page
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </RoleGuard>
  );
}
