import { describe, expect, it, vi } from 'vitest';
import { resolveStartupSession } from '../src/auth/restoreSession';
import { MobileApiError } from '../src/services/apiClient';
import type { UserProfile } from '../src/types/domain';

const recruiterProfile: UserProfile = {
  userId: 'rec-1',
  email: 'hr@acme.example',
  fullName: 'Acme Recruiter',
  role: 'RECRUITER',
  status: 'ACTIVE'
};

describe('resolveStartupSession', () => {
  it('returns unauthenticated when no session is saved', async () => {
    const clearSession = vi.fn(async () => {});
    const result = await resolveStartupSession({
      loadSession: async () => null,
      saveSession: async () => {},
      clearSession,
      fetchMe: async () => recruiterProfile,
      refreshTokens: async () => ({ idToken: 'new' })
    });

    expect(result).toEqual({ status: 'unauthenticated' });
    expect(clearSession).not.toHaveBeenCalled();
  });

  it('clears expired token with no refresh token instead of creating a fake Cached User', async () => {
    const clearSession = vi.fn(async () => {});
    const result = await resolveStartupSession({
      loadSession: async () => ({
        idToken: 'expired-token',
        actorUserId: 'stu-1'
      }),
      saveSession: async () => {},
      clearSession,
      fetchMe: async () => {
        throw new MobileApiError('UNAUTHORIZED', 'Token expired', 401);
      },
      refreshTokens: async () => ({ idToken: 'unused' })
    });

    expect(result).toEqual({ status: 'unauthenticated' });
    expect(clearSession).toHaveBeenCalledTimes(1);
  });

  it('refreshes expired idToken when refreshToken succeeds', async () => {
    const saveSession = vi.fn(async () => {});
    const fetchMe = vi
      .fn<(token: string) => Promise<UserProfile>>()
      .mockRejectedValueOnce(new MobileApiError('UNAUTHORIZED', 'Expired', 401))
      .mockResolvedValueOnce(recruiterProfile);

    const result = await resolveStartupSession({
      loadSession: async () => ({
        idToken: 'old-token',
        refreshToken: 'ref-1',
        actorUserId: 'rec-1'
      }),
      saveSession,
      clearSession: async () => {},
      fetchMe,
      refreshTokens: async () => ({ idToken: 'fresh-token' })
    });

    expect(result).toEqual({
      status: 'authenticated',
      idToken: 'fresh-token',
      user: recruiterProfile,
      refreshed: true
    });
    expect(saveSession).toHaveBeenCalledWith({
      idToken: 'fresh-token',
      actorUserId: 'rec-1',
      refreshToken: 'ref-1',
      cachedProfile: recruiterProfile
    });
  });

  it('clears session if refreshToken itself is rejected', async () => {
    const clearSession = vi.fn(async () => {});
    const result = await resolveStartupSession({
      loadSession: async () => ({
        idToken: 'old-token',
        refreshToken: 'bad-ref',
        actorUserId: 'rec-1',
        cachedProfile: recruiterProfile
      }),
      saveSession: async () => {},
      clearSession,
      fetchMe: async () => {
        throw new MobileApiError('UNAUTHORIZED', 'Expired', 401);
      },
      refreshTokens: async () => {
        throw new MobileApiError('UNAUTHORIZED', 'Refresh expired', 401);
      }
    });

    expect(result).toEqual({ status: 'unauthenticated' });
    expect(clearSession).toHaveBeenCalledTimes(1);
  });

  it('clears legacy session on network error when no real cachedProfile was stored', async () => {
    const clearSession = vi.fn(async () => {});
    const result = await resolveStartupSession({
      loadSession: async () => ({
        idToken: 'stale-token',
        actorUserId: 'stu-old'
      }),
      saveSession: async () => {},
      clearSession,
      fetchMe: async () => {
        throw new Error('Network request failed');
      },
      refreshTokens: async () => ({ idToken: 'unused' })
    });

    expect(result).toEqual({ status: 'unauthenticated' });
    expect(clearSession).toHaveBeenCalledTimes(1);
  });

  it('retains genuine verified cachedProfile with exact role during offline startup', async () => {
    const clearSession = vi.fn(async () => {});
    const result = await resolveStartupSession({
      loadSession: async () => ({
        idToken: 'valid-token',
        actorUserId: 'rec-1',
        cachedProfile: recruiterProfile
      }),
      saveSession: async () => {},
      clearSession,
      fetchMe: async () => {
        throw new Error('Network request failed');
      },
      refreshTokens: async () => ({ idToken: 'unused' })
    });

    expect(result).toEqual({
      status: 'authenticated',
      idToken: 'valid-token',
      user: recruiterProfile,
      refreshed: false
    });
    expect(clearSession).not.toHaveBeenCalled();
  });
});
