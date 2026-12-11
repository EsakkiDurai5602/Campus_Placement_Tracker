'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { apiRequest } from '@/lib/api/client';
import { connectRealtimeSocket } from '@/lib/api/wsClient';
import type { Role, UserProfile } from '@/types/api';

export function getDashboardPathForRole(role: Role): '/tpo' | '/recruiter' | '/student' {
  if (role === 'TPO') return '/tpo';
  if (role === 'RECRUITER') return '/recruiter';
  return '/student';
}

interface AuthContextValue {
  user: UserProfile | null;
  idToken: string | null;
  loading: boolean;
  wsConnected: boolean;
  setSessionTokens: (tokens: { idToken: string; refreshToken?: string; expiresIn: number }) => Promise<void>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function AuthProviderInner({ children }: { children: React.ReactNode }) {
  const [idToken, setIdToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const queryClient = useQueryClient();
  const router = useRouter();

  const loadUserWithToken = useCallback(async (token: string | null) => {
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<UserProfile>('/auth/me', { token });
      setUser(res.data);
    } catch {
      setUser(null);
      setIdToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/session');
        const data = (await res.json()) as { authenticated: boolean; idToken: string | null };
        if (!active) return;
        setIdToken(data.idToken);
        await loadUserWithToken(data.idToken);
      } catch {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadUserWithToken]);

  useEffect(() => {
    if (!idToken || !user) {
      setWsConnected(false);
      return;
    }
    const disconnect = connectRealtimeSocket(
      idToken,
      () => {
        // Real-time status/interview/offer push invalidates caches without manual refresh
        void queryClient.invalidateQueries({ queryKey: ['applications'] });
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['drives'] });
        void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        void queryClient.invalidateQueries({ queryKey: ['chat'] });
      },
      setWsConnected
    );
    return disconnect;
  }, [idToken, user, queryClient]);

  const setSessionTokens = useCallback(
    async (tokens: { idToken: string; refreshToken?: string; expiresIn: number }) => {
      await fetch('/api/auth/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'PlaceTrack'
        },
        body: JSON.stringify(tokens)
      });
      setIdToken(tokens.idToken);
      await loadUserWithToken(tokens.idToken);
    },
    [loadUserWithToken]
  );

  const refreshProfile = useCallback(async () => {
    await loadUserWithToken(idToken);
  }, [idToken, loadUserWithToken]);

  const logout = useCallback(async () => {
    await fetch('/api/auth/session', {
      method: 'DELETE',
      headers: { 'X-Requested-With': 'PlaceTrack' }
    });
    setIdToken(null);
    setUser(null);
    queryClient.clear();
    router.push('/login');
  }, [queryClient, router]);

  return (
    <AuthContext.Provider
      value={{ user, idToken, loading, wsConnected, setSessionTokens, refreshProfile, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: 1
          }
        }
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProviderInner>{children}</AuthProviderInner>
    </QueryClientProvider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside Providers');
  }
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
