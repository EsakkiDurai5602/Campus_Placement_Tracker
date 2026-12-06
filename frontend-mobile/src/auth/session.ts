import * as SecureStore from 'expo-secure-store';
import type { UserProfile } from '../types/domain';

const KEY_ID_TOKEN = 'placetrack_id_token';
const KEY_REFRESH_TOKEN = 'placetrack_refresh_token';
const KEY_ACTOR_ID = 'placetrack_actor_user_id';
const KEY_CACHED_PROFILE = 'placetrack_cached_profile';

export interface StoredSession {
  idToken: string;
  refreshToken?: string;
  actorUserId: string;
  cachedProfile?: UserProfile;
}

export async function saveSecureSession(session: StoredSession): Promise<void> {
  await SecureStore.setItemAsync(KEY_ID_TOKEN, session.idToken);
  await SecureStore.setItemAsync(KEY_ACTOR_ID, session.actorUserId);
  if (session.refreshToken) {
    await SecureStore.setItemAsync(KEY_REFRESH_TOKEN, session.refreshToken);
  }
  if (session.cachedProfile) {
    await SecureStore.setItemAsync(KEY_CACHED_PROFILE, JSON.stringify(session.cachedProfile));
  }
}

export async function loadSecureSession(): Promise<StoredSession | null> {
  const [idToken, refreshToken, actorUserId, cachedProfileRaw] = await Promise.all([
    SecureStore.getItemAsync(KEY_ID_TOKEN),
    SecureStore.getItemAsync(KEY_REFRESH_TOKEN),
    SecureStore.getItemAsync(KEY_ACTOR_ID),
    SecureStore.getItemAsync(KEY_CACHED_PROFILE)
  ]);
  if (!idToken || !actorUserId) {
    return null;
  }
  let cachedProfile: UserProfile | undefined;
  if (cachedProfileRaw) {
    try {
      const parsed = JSON.parse(cachedProfileRaw) as Partial<UserProfile>;
      if (parsed && typeof parsed.userId === 'string' && typeof parsed.role === 'string') {
        cachedProfile = parsed as UserProfile;
      }
    } catch {
      cachedProfile = undefined;
    }
  }
  return {
    idToken,
    actorUserId,
    ...(refreshToken ? { refreshToken } : {}),
    ...(cachedProfile ? { cachedProfile } : {})
  };
}

export async function clearSecureSession(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_ID_TOKEN),
    SecureStore.deleteItemAsync(KEY_REFRESH_TOKEN),
    SecureStore.deleteItemAsync(KEY_ACTOR_ID),
    SecureStore.deleteItemAsync(KEY_CACHED_PROFILE)
  ]);
}
