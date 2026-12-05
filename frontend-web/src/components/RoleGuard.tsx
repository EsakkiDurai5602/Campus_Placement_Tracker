'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/features/auth/AuthContext';
import type { Role } from '@/types/api';
import { Card, ErrorBanner, SkeletonCard } from './ui/primitives';

export function RoleGuard({
  allowedRoles,
  children
}: {
  allowedRoles: Role[];
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading) {
    return <SkeletonCard />;
  }

  if (!user) {
    return null;
  }

  if (!allowedRoles.includes(user.role)) {
    return (
      <Card className="mx-auto max-w-lg">
        <ErrorBanner
          message={`Access denied: ${user.role} accounts cannot view this page. Backend APIs also enforce this boundary.`}
        />
      </Card>
    );
  }

  return <>{children}</>;
}
