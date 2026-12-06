import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { clearSecureSession, loadSecureSession, saveSecureSession } from '../auth/session';
import { resolveStartupSession } from '../auth/restoreSession';
import { expoSqlExecutor } from '../database/expoSqliteAdapter';
import { OfflineStore } from '../database/offlineStore';
import { mobileApiRequest } from '../services/apiClient';
import { connectMobileRealtime } from '../services/wsClient';
import { syncOutboxForUser, type SyncRunSummary } from '../sync/syncEngine';
import type { UserProfile } from '../types/domain';

interface MobileAuthContextValue {
  user: UserProfile | null;
  idToken: string | null;
  isOnline: boolean;
  lastSyncedAt: string | null;
  loading: boolean;
  store: OfflineStore;
  signInWithTokens: (tokens: {
    idToken: string;
    refreshToken?: string;
  }) => Promise<UserProfile>;
  triggerSync: () => Promise<SyncRunSummary | null>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const MobileAuthContext = createContext<MobileAuthContextValue | null>(null);
const storeInstance = new OfflineStore(expoSqlExecutor);

export function MobileAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      setIsOnline(Boolean(state.isConnected));
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await storeInstance.migrate();
        const restored = await resolveStartupSession({
          loadSession: loadSecureSession,
          saveSession: saveSecureSession,
          clearSession: clearSecureSession,
          fetchMe: async (token) => {
            const me = await mobileApiRequest<UserProfile>('/auth/me', { token });
            return me.data;
          },
          refreshTokens: async (refreshToken) => {
            const refreshed = await mobileApiRequest<{ idToken: string; refreshToken?: string }>(
              '/auth/refresh',
              { method: 'POST', body: { refreshToken } }
            );
            return refreshed.data;
          }
        });
        if (!active) return;
        if (restored.status === 'authenticated') {
          setIdToken(restored.idToken);
          setUser(restored.user);
          setLastSyncedAt(await storeInstance.getLastSyncedAt(restored.user.userId));
        } else {
          setIdToken(null);
          setUser(null);
          setLastSyncedAt(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const triggerSync = useCallback(async (): Promise<SyncRunSummary | null> => {
    if (!idToken || !user || !isOnline) {
      return null;
    }
    const summary = await syncOutboxForUser({
      actorUserId: user.userId,
      idToken,
      store: storeInstance
    });
    const nowIso = new Date().toISOString();
    await storeInstance.setLastSyncedAt(user.userId, nowIso);
    setLastSyncedAt(nowIso);
    return summary;
  }, [idToken, user, isOnline]);

  useEffect(() => {
    if (isOnline && idToken && user) {
      void triggerSync();
    }
  }, [isOnline, idToken, user, triggerSync]);

  useEffect(() => {
    if (!idToken || !user) return;
    return connectMobileRealtime(idToken, () => {
      void triggerSync();
    });
  }, [idToken, user, triggerSync]);

  const signInWithTokens = useCallback(
    async (tokens: { idToken: string; refreshToken?: string }) => {
      const me = await mobileApiRequest<UserProfile>('/auth/me', { token: tokens.idToken });
      await saveSecureSession({
        idToken: tokens.idToken,
        actorUserId: me.data.userId,
        ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
        cachedProfile: me.data
      });
      setIdToken(tokens.idToken);
      setUser(me.data);
      setLastSyncedAt(await storeInstance.getLastSyncedAt(me.data.userId));
      return me.data;
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    if (!idToken) return;
    const me = await mobileApiRequest<UserProfile>('/auth/me', { token: idToken });
    const existing = await loadSecureSession();
    await saveSecureSession({
      idToken,
      actorUserId: me.data.userId,
      ...(existing?.refreshToken ? { refreshToken: existing.refreshToken } : {}),
      cachedProfile: me.data
    });
    setUser(me.data);
  }, [idToken]);

  const logout = useCallback(async () => {
    const actorId = user?.userId;
    await clearSecureSession();
    if (actorId) {
      await storeInstance.clearUserPartition(actorId);
    }
    setIdToken(null);
    setUser(null);
    setLastSyncedAt(null);
  }, [user]);

  return (
    <MobileAuthContext.Provider
      value={{
        user,
        idToken,
        isOnline,
        lastSyncedAt,
        loading,
        store: storeInstance,
        signInWithTokens,
        triggerSync,
        refreshProfile,
        logout
      }}
    >
      {children}
    </MobileAuthContext.Provider>
  );
}

export function useMobileAuth(): MobileAuthContextValue {
  const ctx = useContext(MobileAuthContext);
  if (!ctx) {
    throw new Error('useMobileAuth must be used inside MobileAuthProvider');
  }
  return ctx;
}
