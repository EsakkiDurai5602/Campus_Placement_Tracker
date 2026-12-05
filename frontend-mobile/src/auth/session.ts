import * as SecureStore from 'expo-secure-store';

const KEY_ID_TOKEN = 'placetrack_id_token';
const KEY_REFRESH_TOKEN = 'placetrack_refresh_token';
const KEY_ACTOR_ID = 'placetrack_actor_user_id';

export interface StoredSession {
  idToken: string;
  refreshToken?: string;
  actorUserId: string;
}

export async function saveSecureSession(session: StoredSession): Promise<void> {
  await SecureStore.setItemAsync(KEY_ID_TOKEN, session.idToken);
  await SecureStore.setItemAsync(KEY_ACTOR_ID, session.actorUserId);
  if (session.refreshToken) {
    await SecureStore.setItemAsync(KEY_REFRESH_TOKEN, session.refreshToken);
  }
}

export async function loadSecureSession(): Promise<StoredSession | null> {
  const [idToken, refreshToken, actorUserId] = await Promise.all([
    SecureStore.getItemAsync(KEY_ID_TOKEN),
    SecureStore.getItemAsync(KEY_REFRESH_TOKEN),
    SecureStore.getItemAsync(KEY_ACTOR_ID)
  ]);
  if (!idToken || !actorUserId) {
    return null;
  }
  return {
    idToken,
    actorUserId,
    ...(refreshToken ? { refreshToken } : {})
  };
}

export async function clearSecureSession(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_ID_TOKEN),
    SecureStore.deleteItemAsync(KEY_REFRESH_TOKEN),
    SecureStore.deleteItemAsync(KEY_ACTOR_ID)
  ]);
}
