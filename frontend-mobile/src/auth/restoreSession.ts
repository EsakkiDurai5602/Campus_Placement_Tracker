import { MobileApiError } from '../services/apiClient';
import type { UserProfile } from '../types/domain';
import type { StoredSession } from './session';

export interface StartupSessionDeps {
  loadSession: () => Promise<StoredSession | null>;
  saveSession: (session: StoredSession) => Promise<void>;
  clearSession: () => Promise<void>;
  fetchMe: (token: string) => Promise<UserProfile>;
  refreshTokens: (refreshToken: string) => Promise<{ idToken: string; refreshToken?: string }>;
}

export type StartupSessionResult =
  | { status: 'authenticated'; idToken: string; user: UserProfile; refreshed: boolean }
  | { status: 'unauthenticated' };

function isAuthRejection(err: unknown): boolean {
  return err instanceof MobileApiError && (err.statusCode === 401 || err.statusCode === 403);
}

/**
 * Restores a persisted mobile session safely without fabricating fake "Cached User" identities:
 * - Refreshes expired tokens via Cognito refreshToken when /auth/me returns 401/403.
 * - Clears SecureStore and returns unauthenticated if tokens are rejected or no verified profile exists.
 * - Allows offline startup only when a genuine previously verified profile was cached.
 */
export async function resolveStartupSession(
  deps: StartupSessionDeps
): Promise<StartupSessionResult> {
  const stored = await deps.loadSession();
  if (!stored) {
    return { status: 'unauthenticated' };
  }

  try {
    const me = await deps.fetchMe(stored.idToken);
    await deps.saveSession({
      idToken: stored.idToken,
      actorUserId: me.userId,
      ...(stored.refreshToken ? { refreshToken: stored.refreshToken } : {}),
      cachedProfile: me
    });
    return { status: 'authenticated', idToken: stored.idToken, user: me, refreshed: false };
  } catch (err) {
    if (isAuthRejection(err)) {
      if (stored.refreshToken) {
        try {
          const renewed = await deps.refreshTokens(stored.refreshToken);
          const me = await deps.fetchMe(renewed.idToken);
          await deps.saveSession({
            idToken: renewed.idToken,
            actorUserId: me.userId,
            refreshToken: renewed.refreshToken ?? stored.refreshToken,
            cachedProfile: me
          });
          return { status: 'authenticated', idToken: renewed.idToken, user: me, refreshed: true };
        } catch (refreshErr) {
          if (isAuthRejection(refreshErr) || !stored.cachedProfile) {
            await deps.clearSession();
            return { status: 'unauthenticated' };
          }
          return {
            status: 'authenticated',
            idToken: stored.idToken,
            user: stored.cachedProfile,
            refreshed: false
          };
        }
      }
      await deps.clearSession();
      return { status: 'unauthenticated' };
    }

    if (stored.cachedProfile) {
      return {
        status: 'authenticated',
        idToken: stored.idToken,
        user: stored.cachedProfile,
        refreshed: false
      };
    }

    await deps.clearSession();
    return { status: 'unauthenticated' };
  }
}
