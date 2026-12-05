import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';
import { queueOfflineApplication } from '../../src/sync/syncEngine';
import type { PlacementDrive } from '../../src/types/domain';

export default function MobileDriveDetailScreen() {
  const { driveId } = useLocalSearchParams<{ driveId: string }>();
  const { user, idToken, isOnline, store } = useMobileAuth();
  const router = useRouter();
  const [drive, setDrive] = useState<PlacementDrive | null>(null);
  const [coverNote, setCoverNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !driveId) return;
    (async () => {
      const cached = (await store.getCachedDrives(user.userId)).find((d) => d.driveId === driveId);
      if (cached) setDrive(cached);
      if (isOnline && idToken) {
        try {
          const res = await mobileApiRequest<PlacementDrive>(`/drives/${driveId}`, { token: idToken });
          setDrive(res.data);
        } catch {
          // Keep cached copy if offline/transient failure
        }
      }
    })();
  }, [user, driveId, isOnline, idToken, store]);

  const handleApply = async () => {
    if (!user || !drive) return;
    setMessage(null);

    if (isOnline && idToken) {
      try {
        await mobileApiRequest(`/drives/${drive.driveId}/applications`, {
          method: 'POST',
          token: idToken,
          body: coverNote.trim() ? { coverNote: coverNote.trim() } : {}
        });
        router.replace('/(tabs)/applications');
        return;
      } catch (err) {
        if (err instanceof MobileApiError && err.statusCode >= 400 && err.statusCode < 500) {
          setMessage(err.message);
          return;
        }
      }
    }

    // Offline or transient network failure -> queue in SQLite outbox as PENDING_SYNC
    try {
      await queueOfflineApplication({
        actorUserId: user.userId,
        drive,
        coverNote: coverNote.trim() || undefined,
        store
      });
      setMessage('Saved offline as PENDING_SYNC. It will automatically sync when online.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to queue offline application.');
    }
  };

  return (
    <View style={styles.container}>
      <OfflineBanner />
      {!drive ? (
        <Text>Loading drive...</Text>
      ) : (
        <View style={styles.card}>
          <Text style={styles.company}>{drive.companyName}</Text>
          <Text style={styles.role}>{drive.roleTitle}</Text>
          <Text style={styles.desc}>{drive.description}</Text>
          <Text style={styles.meta}>Min CGPA: {drive.eligibility.minCgpa}</Text>
          {user?.role === 'STUDENT' && (
            <>
              <TextInput
                style={styles.input}
                placeholder="Optional cover note"
                value={coverNote}
                onChangeText={setCoverNote}
              />
              <Pressable style={styles.btn} onPress={handleApply}>
                <Text style={styles.btnText}>
                  {isOnline ? 'Apply Now' : 'Queue Application Offline'}
                </Text>
              </Pressable>
            </>
          )}
          {message && <Text style={styles.msg}>{message}</Text>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#f8fafc' },
  card: { backgroundColor: '#fff', padding: 16, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  company: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  role: { fontSize: 15, fontWeight: '600', color: '#4338ca', marginTop: 2 },
  desc: { fontSize: 14, color: '#334155', marginTop: 10 },
  meta: { fontSize: 12, color: '#64748b', marginTop: 8, marginBottom: 14 },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, padding: 10, marginBottom: 12 },
  btn: { backgroundColor: '#4f46e5', padding: 12, borderRadius: 8, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700' },
  msg: { marginTop: 12, fontSize: 13, color: '#0f172a', backgroundColor: '#fef3c7', padding: 10, borderRadius: 8 }
});
