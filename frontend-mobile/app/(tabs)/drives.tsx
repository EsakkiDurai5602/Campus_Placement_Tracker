import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { mobileApiRequest } from '../../src/services/apiClient';
import type { PlacementDrive } from '../../src/types/domain';

export default function MobileDrivesScreen() {
  const { user, idToken, isOnline, store } = useMobileAuth();
  const router = useRouter();
  const [drives, setDrives] = useState<PlacementDrive[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadDrives = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    try {
      if (isOnline && idToken) {
        const res = await mobileApiRequest<PlacementDrive[]>('/drives?limit=30', { token: idToken });
        await store.saveDrives(user.userId, res.data, new Date().toISOString());
        setDrives(res.data);
      } else {
        setDrives(await store.getCachedDrives(user.userId));
      }
    } catch {
      setDrives(await store.getCachedDrives(user.userId));
    } finally {
      setRefreshing(false);
    }
  }, [user, isOnline, idToken, store]);

  useEffect(() => {
    void loadDrives();
  }, [loadDrives]);

  return (
    <View style={styles.container}>
      <OfflineBanner onManualSync={loadDrives} />
      <FlatList
        data={drives}
        keyExtractor={(item) => item.driveId}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadDrives} />}
        ListEmptyComponent={<Text style={styles.empty}>No cached or live placement drives found.</Text>}
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            onPress={() => router.push({ pathname: '/drive/[driveId]', params: { driveId: item.driveId } })}
          >
            <View style={styles.row}>
              <Text style={styles.company}>{item.companyName}</Text>
              <Text style={styles.badge}>{item.status}</Text>
            </View>
            <Text style={styles.role}>{item.roleTitle}</Text>
            <Text style={styles.meta}>
              Min CGPA {item.eligibility.minCgpa} • {item.locations.join(', ')}
            </Text>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#f8fafc' },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  company: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  badge: { fontSize: 11, fontWeight: '700', color: '#047857', backgroundColor: '#d1fae5', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 },
  role: { fontSize: 14, color: '#4338ca', fontWeight: '600', marginTop: 2 },
  meta: { fontSize: 12, color: '#64748b', marginTop: 6 },
  empty: { textAlign: 'center', color: '#64748b', marginTop: 40 }
});
