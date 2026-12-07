import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';
import type { MobileApplication, PlacementDrive } from '../../src/types/domain';

function toDriveMap(drives: PlacementDrive[]): Record<string, PlacementDrive> {
  const map: Record<string, PlacementDrive> = {};
  for (const drive of drives) {
    map[drive.driveId] = drive;
  }
  return map;
}

export default function MobileApplicationsScreen() {
  const { user, idToken, isOnline, store } = useMobileAuth();
  const router = useRouter();
  const [apps, setApps] = useState<MobileApplication[]>([]);
  const [driveMap, setDriveMap] = useState<Record<string, PlacementDrive>>({});
  const [refreshing, setRefreshing] = useState(false);

  const loadApps = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    try {
      let cachedDrives = await store.getCachedDrives(user.userId);
      if (isOnline && idToken && user.role === 'STUDENT') {
        const res = await mobileApiRequest<Array<Omit<MobileApplication, 'localSyncState'>>>(
          '/users/me/applications?limit=50',
          { token: idToken }
        );
        const mapped: MobileApplication[] = res.data.map((a) => ({ ...a, localSyncState: 'SYNCED' }));
        await store.saveSyncedApplications(user.userId, mapped, new Date().toISOString());

        const knownIds = new Set(cachedDrives.map((d) => d.driveId));
        const needsDriveLookup = mapped.some((a) => !a.companyName && !knownIds.has(a.driveId));
        if (needsDriveLookup) {
          try {
            const driveRes = await mobileApiRequest<PlacementDrive[]>('/drives?limit=100', {
              token: idToken
            });
            await store.saveDrives(user.userId, driveRes.data, new Date().toISOString());
            cachedDrives = driveRes.data;
          } catch {
            // Keep existing cached drives if lookup fails
          }
        }
      }
      setDriveMap(toDriveMap(cachedDrives));
      setApps(await store.getCachedApplications(user.userId));
    } catch {
      setDriveMap(toDriveMap(await store.getCachedDrives(user.userId)));
      setApps(await store.getCachedApplications(user.userId));
    } finally {
      setRefreshing(false);
    }
  }, [user, isOnline, idToken, store]);

  useEffect(() => {
    void loadApps();
  }, [loadApps]);

  const handleViewResume = async (resumeDocId: string, applicationId: string) => {
    if (!isOnline || !idToken) {
      Alert.alert('Offline', 'Connect to the internet to open your uploaded resume.');
      return;
    }
    try {
      const res = await mobileApiRequest<{ downloadUrl: string }>(
        `/documents/${resumeDocId}/download-url`,
        {
          method: 'POST',
          token: idToken,
          body: { applicationId }
        }
      );
      await Linking.openURL(res.data.downloadUrl);
    } catch (err) {
      Alert.alert(
        'Resume Unavailable',
        err instanceof MobileApiError ? err.message : 'Unable to generate resume link.'
      );
    }
  };

  const pendingCount = apps.filter((a) => a.localSyncState === 'PENDING_SYNC').length;

  return (
    <View style={styles.container}>
      <OfflineBanner onManualSync={loadApps} />

      <View style={styles.summaryRow}>
        <View style={styles.summaryTile}>
          <Ionicons name="documents-outline" size={16} color="#4f46e5" />
          <Text style={styles.summaryVal}>{apps.length}</Text>
          <Text style={styles.summaryLabel}>Total</Text>
        </View>
        <View style={styles.summaryTile}>
          <Ionicons name="checkmark-done-outline" size={16} color="#059669" />
          <Text style={styles.summaryVal}>{apps.length - pendingCount}</Text>
          <Text style={styles.summaryLabel}>Synced</Text>
        </View>
        <View style={styles.summaryTile}>
          <Ionicons name="time-outline" size={16} color="#d97706" />
          <Text style={styles.summaryVal}>{pendingCount}</Text>
          <Text style={styles.summaryLabel}>Pending Sync</Text>
        </View>
      </View>

      <FlatList
        data={apps}
        keyExtractor={(item) => item.applicationId}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadApps} tintColor="#4f46e5" />}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="document-text-outline" size={38} color="#94a3b8" />
            <Text style={styles.emptyTitle}>No applications yet</Text>
            <Text style={styles.emptySub}>Open a placement drive to apply online or queue offline.</Text>
          </View>
        }
        renderItem={({ item }) => {
          const isPending = item.localSyncState === 'PENDING_SYNC';
          const isOffered = item.status === 'OFFERED' || item.status === 'SELECTED';
          const isRejected = item.status === 'REJECTED' || item.status === 'WITHDRAWN';
          const linkedDrive = driveMap[item.driveId];
          const companyName = item.companyName ?? linkedDrive?.companyName;
          const roleTitle = item.roleTitle ?? linkedDrive?.roleTitle;
          const primaryTitle = companyName
            ? roleTitle
              ? `${companyName} — ${roleTitle}`
              : companyName
            : `Drive #${item.driveId.slice(0, 12)}`;
          return (
            <Pressable
              style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
              onPress={() =>
                router.push({ pathname: '/drive/[driveId]', params: { driveId: item.driveId } })
              }
            >
              <View style={styles.row}>
                <View style={styles.titleRow}>
                  <Ionicons
                    name={
                      isPending
                        ? 'cloud-upload-outline'
                        : isOffered
                        ? 'trophy-outline'
                        : isRejected
                        ? 'close-circle-outline'
                        : 'checkmark-circle-outline'
                    }
                    size={18}
                    color={
                      isPending
                        ? '#b45309'
                        : isOffered
                        ? '#047857'
                        : isRejected
                        ? '#be123c'
                        : '#4338ca'
                    }
                  />
                  <Text style={styles.drive} numberOfLines={2}>
                    {primaryTitle}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.badge,
                    isPending
                      ? styles.pending
                      : isOffered
                      ? styles.offered
                      : isRejected
                      ? styles.rejected
                      : styles.synced
                  ]}
                >
                  {isPending ? 'PENDING SYNC' : item.status.replace(/_/g, ' ')}
                </Text>
              </View>
              {item.coverNote ? (
                <Text style={styles.note} numberOfLines={2}>
                  {item.coverNote}
                </Text>
              ) : null}
              <View style={styles.footerRow}>
                <View style={styles.metaWrap}>
                  <Ionicons name="calendar-outline" size={12} color="#64748b" />
                  <Text style={styles.meta}>
                    Updated {new Date(item.updatedAt).toLocaleString()}
                  </Text>
                </View>
                <View style={styles.footerActions}>
                  {item.resumeDocId ? (
                    <Pressable
                      style={({ pressed }) => [styles.resumeBtn, pressed && styles.cardPressed]}
                      onPress={() => void handleViewResume(item.resumeDocId!, item.applicationId)}
                    >
                      <Ionicons name="document-text-outline" size={13} color="#4338ca" />
                      <Text style={styles.resumeBtnText}>View Resume</Text>
                    </Pressable>
                  ) : null}
                  <Ionicons name="chevron-forward" size={14} color="#94a3b8" />
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 14, backgroundColor: '#f1f5f9' },
  summaryRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  summaryTile: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  summaryVal: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  summaryLabel: { fontSize: 10, fontWeight: '600', color: '#64748b' },
  card: {
    backgroundColor: '#ffffff',
    padding: 14,
    borderRadius: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  cardPressed: { backgroundColor: '#f8fafc' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, flexShrink: 1 },
  drive: { fontSize: 14, fontWeight: '700', color: '#0f172a', flex: 1, flexShrink: 1 },
  badge: { fontSize: 10, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  pending: { backgroundColor: '#fef3c7', color: '#92400e' },
  offered: { backgroundColor: '#dcfce7', color: '#15803d' },
  rejected: { backgroundColor: '#ffe4e6', color: '#be123c' },
  synced: { backgroundColor: '#e0e7ff', color: '#3730a3' },
  note: { fontSize: 12, color: '#475569', marginTop: 8 },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  metaWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { fontSize: 11, color: '#64748b' },
  footerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  resumeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#eef2ff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8
  },
  resumeBtnText: { fontSize: 11, fontWeight: '700', color: '#4338ca' },
  emptyBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#334155', marginTop: 6 },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center' }
});
