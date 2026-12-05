import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { mobileApiRequest } from '../../src/services/apiClient';
import type { MobileApplication } from '../../src/types/domain';

export default function MobileApplicationsScreen() {
  const { user, idToken, isOnline, store } = useMobileAuth();
  const [apps, setApps] = useState<MobileApplication[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadApps = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    try {
      if (isOnline && idToken && user.role === 'STUDENT') {
        const res = await mobileApiRequest<Array<Omit<MobileApplication, 'localSyncState'>>>(
          '/users/me/applications?limit=50',
          { token: idToken }
        );
        const mapped: MobileApplication[] = res.data.map((a) => ({ ...a, localSyncState: 'SYNCED' }));
        await store.saveSyncedApplications(user.userId, mapped, new Date().toISOString());
      }
      setApps(await store.getCachedApplications(user.userId));
    } catch {
      setApps(await store.getCachedApplications(user.userId));
    } finally {
      setRefreshing(false);
    }
  }, [user, isOnline, idToken, store]);

  useEffect(() => {
    void loadApps();
  }, [loadApps]);

  return (
    <View style={styles.container}>
      <OfflineBanner onManualSync={loadApps} />
      <FlatList
        data={apps}
        keyExtractor={(item) => item.applicationId}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadApps} />}
        ListEmptyComponent={<Text style={styles.empty}>No applications yet.</Text>}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.drive}>Drive: {item.driveId.slice(0, 12)}</Text>
              <Text style={[styles.badge, item.localSyncState === 'PENDING_SYNC' ? styles.pending : styles.synced]}>
                {item.localSyncState === 'PENDING_SYNC' ? 'PENDING SYNC' : item.status}
              </Text>
            </View>
            <Text style={styles.meta}>Updated: {new Date(item.updatedAt).toLocaleString()}</Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#f8fafc' },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  drive: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  badge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 },
  pending: { backgroundColor: '#fef3c7', color: '#92400e' },
  synced: { backgroundColor: '#e0e7ff', color: '#3730a3' },
  meta: { fontSize: 12, color: '#64748b', marginTop: 6 },
  empty: { textAlign: 'center', color: '#64748b', marginTop: 40 }
});
