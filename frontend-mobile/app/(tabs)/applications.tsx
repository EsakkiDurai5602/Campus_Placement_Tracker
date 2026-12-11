import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { PaginationFooter } from '../../src/components/PaginationFooter';
import { ApplicationWorkflowModal } from '../../src/features/applications/ApplicationWorkflowModal';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';
import type { MobileApplication, PlacementDrive } from '../../src/types/domain';

function toDriveMap(drives: PlacementDrive[]): Record<string, PlacementDrive> {
  const map: Record<string, PlacementDrive> = {};
  for (const drive of drives) {
    map[drive.driveId] = drive;
  }
  return map;
}

const WITHDRAWABLE_STATUSES = new Set([
  'APPLIED',
  'UNDER_REVIEW',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED'
]);

export default function MobileApplicationsScreen() {
  const { user, idToken, isOnline, store } = useMobileAuth();
  const router = useRouter();
  const [apps, setApps] = useState<MobileApplication[]>([]);
  const [drives, setDrives] = useState<PlacementDrive[]>([]);
  const [selectedDriveId, setSelectedDriveId] = useState<string | null>(null);
  const [driveMap, setDriveMap] = useState<Record<string, PlacementDrive>>({});
  const [workflowTarget, setWorkflowTarget] = useState<MobileApplication | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMoreApps, setLoadingMoreApps] = useState(false);
  const [loadingMoreDrives, setLoadingMoreDrives] = useState(false);
  const [applicationNextCursor, setApplicationNextCursor] = useState<string | undefined>();
  const [driveNextCursor, setDriveNextCursor] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const staffDrivesLoaded = useRef(false);

  const isStaff = user?.role === 'RECRUITER' || user?.role === 'TPO';

  const loadApps = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    setApplicationNextCursor(undefined);
    setError(null);
    try {
      let cachedDrives = await store.getCachedDrives(user.userId);

      if (isOnline && idToken) {
        if (isStaff) {
          const driveRes = await mobileApiRequest<PlacementDrive[]>('/drives?limit=50', {
            token: idToken
          });
          await store.saveDrives(user.userId, driveRes.data, new Date().toISOString());
          cachedDrives = await store.getCachedDrives(user.userId);
          if (!staffDrivesLoaded.current) {
            setDriveNextCursor(driveRes.meta.nextCursor);
            staffDrivesLoaded.current = true;
          }
          setDrives(cachedDrives);

          const targetDriveId = selectedDriveId ?? cachedDrives[0]?.driveId ?? null;
          if (targetDriveId && !selectedDriveId) {
            setSelectedDriveId(targetDriveId);
          }

          if (targetDriveId) {
            const appsRes = await mobileApiRequest<Array<Omit<MobileApplication, 'localSyncState'>>>(
              `/drives/${targetDriveId}/applications?limit=50`,
              { token: idToken }
            );
            setApps(appsRes.data.map((a) => ({ ...a, localSyncState: 'SYNCED' })));
            setApplicationNextCursor(appsRes.meta.nextCursor);
          } else {
            setApps([]);
          }
          setDriveMap(toDriveMap(cachedDrives));
          return;
        }

        const res = await mobileApiRequest<Array<Omit<MobileApplication, 'localSyncState'>>>(
          '/users/me/applications?limit=50',
          { token: idToken }
        );
        setApplicationNextCursor(res.meta.nextCursor);
        const mapped: MobileApplication[] = res.data.map((a) => ({ ...a, localSyncState: 'SYNCED' }));
        await store.saveSyncedApplications(user.userId, mapped, new Date().toISOString());
      }

      setDrives(cachedDrives);
      setDriveMap(toDriveMap(cachedDrives));
      setApps(await store.getCachedApplications(user.userId));
    } catch {
      const cachedDrives = await store.getCachedDrives(user.userId);
      setDrives(cachedDrives);
      setDriveMap(toDriveMap(cachedDrives));
      if (!isStaff) {
        setApps(await store.getCachedApplications(user.userId));
      }
    } finally {
      setRefreshing(false);
    }
  }, [user, isOnline, idToken, isStaff, selectedDriveId, store]);

  const loadMoreDrives = useCallback(async () => {
    if (!user || !idToken || !isOnline || !driveNextCursor || loadingMoreDrives) return;
    setLoadingMoreDrives(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: '50', cursor: driveNextCursor });
      const res = await mobileApiRequest<PlacementDrive[]>(`/drives?${params.toString()}`, {
        token: idToken
      });
      await store.saveDrives(user.userId, res.data, new Date().toISOString());
      setDrives((current) => {
        const existing = new Set(current.map((drive) => drive.driveId));
        return [...current, ...res.data.filter((drive) => !existing.has(drive.driveId))];
      });
      setDriveMap((current) => ({ ...current, ...toDriveMap(res.data) }));
      setDriveNextCursor(res.meta.nextCursor);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load more drives.');
    } finally {
      setLoadingMoreDrives(false);
    }
  }, [user, idToken, isOnline, driveNextCursor, loadingMoreDrives, store]);

  const loadMoreApplications = useCallback(async () => {
    if (!user || !idToken || !isOnline || !applicationNextCursor || loadingMoreApps) return;
    setLoadingMoreApps(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: '50', cursor: applicationNextCursor });
      if (isStaff) {
        const targetDriveId = selectedDriveId ?? drives[0]?.driveId;
        if (!targetDriveId) return;
        const res = await mobileApiRequest<Array<Omit<MobileApplication, 'localSyncState'>>>(
          `/drives/${targetDriveId}/applications?${params.toString()}`,
          { token: idToken }
        );
        const page = res.data.map((app) => ({ ...app, localSyncState: 'SYNCED' as const }));
        setApps((current) => {
          const existing = new Set(current.map((app) => app.applicationId));
          return [...current, ...page.filter((app) => !existing.has(app.applicationId))];
        });
        setApplicationNextCursor(res.meta.nextCursor);
      } else {
        const res = await mobileApiRequest<Array<Omit<MobileApplication, 'localSyncState'>>>(
          `/users/me/applications?${params.toString()}`,
          { token: idToken }
        );
        const page = res.data.map((app) => ({ ...app, localSyncState: 'SYNCED' as const }));
        await store.saveSyncedApplications(user.userId, page, new Date().toISOString());
        setApps(await store.getCachedApplications(user.userId));
        setApplicationNextCursor(res.meta.nextCursor);
      }
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load more applications.');
    } finally {
      setLoadingMoreApps(false);
    }
  }, [
    user,
    idToken,
    isOnline,
    applicationNextCursor,
    loadingMoreApps,
    isStaff,
    selectedDriveId,
    drives,
    store
  ]);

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

  const handleStatusUpdate = async (
    applicationId: string,
    status: 'SHORTLISTED' | 'REJECTED' | 'WITHDRAWN',
    reason?: string
  ) => {
    if (!isOnline || !idToken) {
      Alert.alert('Offline', 'Internet connection is required to update application status.');
      return;
    }
    try {
      await mobileApiRequest(`/applications/${applicationId}/status`, {
        method: 'PATCH',
        token: idToken,
        body: { status, ...(reason ? { reason } : {}) }
      });
      await loadApps();
    } catch (err) {
      Alert.alert(
        'Update Failed',
        err instanceof MobileApiError ? err.message : 'Unable to update application status.'
      );
    }
  };

  const confirmWithdraw = (app: MobileApplication) => {
    Alert.alert('Withdraw Application?', 'This cancels your active candidacy for this drive.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Withdraw',
        style: 'destructive',
        onPress: () => void handleStatusUpdate(app.applicationId, 'WITHDRAWN', 'Student requested withdrawal')
      }
    ]);
  };

  const pendingCount = apps.filter((a) => a.localSyncState === 'PENDING_SYNC').length;

  return (
    <View style={styles.container}>
      <OfflineBanner onManualSync={loadApps} />
      {error && <Text style={styles.errorText}>{error}</Text>}

      {isStaff ? (
        <View style={styles.driveSelectorWrap}>
          <Text style={styles.selectorLabel}>Select Drive ({drives.length})</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.driveChips}
          >
            {drives.map((d) => {
              const active = d.driveId === selectedDriveId;
              return (
                <Pressable
                  key={d.driveId}
                  style={[styles.driveChip, active && styles.driveChipActive]}
                  onPress={() => setSelectedDriveId(d.driveId)}
                >
                  <Text style={[styles.driveChipText, active && styles.driveChipTextActive]}>
                    {d.companyName} — {d.roleTitle}
                  </Text>
                </Pressable>
              );
            })}
            {driveNextCursor && (
              <Pressable
                style={styles.driveChip}
                disabled={loadingMoreDrives}
                onPress={() => void loadMoreDrives()}
              >
                <Text style={styles.driveChipText}>
                  {loadingMoreDrives ? 'Loading...' : 'Load More Drives'}
                </Text>
              </Pressable>
            )}
          </ScrollView>
        </View>
      ) : (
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
      )}

      <FlatList
        data={apps}
        keyExtractor={(item) => item.applicationId}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={loadApps} tintColor="#4f46e5" />
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="document-text-outline" size={38} color="#94a3b8" />
            <Text style={styles.emptyTitle}>
              {isStaff ? 'No applicants for selected drive' : 'No applications yet'}
            </Text>
            <Text style={styles.emptySub}>
              {isStaff
                ? 'Choose another assigned drive above or pull down to refresh.'
                : 'Open a placement drive to apply online or queue offline.'}
            </Text>
          </View>
        }
        ListFooterComponent={
          <PaginationFooter
            hasMore={Boolean(applicationNextCursor)}
            loading={loadingMoreApps}
            onLoadMore={() => void loadMoreApplications()}
            label="Load More Applications"
          />
        }
        renderItem={({ item }) => {
          const isPending = item.localSyncState === 'PENDING_SYNC';
          const isOffered = item.status === 'OFFERED' || item.status === 'SELECTED';
          const isRejected = item.status === 'REJECTED' || item.status === 'WITHDRAWN';
          const linkedDrive = driveMap[item.driveId];
          const companyName = item.companyName ?? linkedDrive?.companyName;
          const roleTitle = item.roleTitle ?? linkedDrive?.roleTitle;
          const primaryTitle = isStaff
            ? item.studentName ?? item.studentEmail ?? item.studentId
            : companyName
            ? roleTitle
              ? `${companyName} — ${roleTitle}`
              : companyName
            : `Drive #${item.driveId.slice(0, 12)}`;

          return (
            <Pressable
              style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
              onPress={() => {
                if (isStaff || !isPending) {
                  setWorkflowTarget(item);
                } else {
                  router.push({ pathname: '/drive/[driveId]', params: { driveId: item.driveId } });
                }
              }}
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

              {isStaff && (item.studentEmail || item.studentDepartment) && (
                <Text style={styles.staffMeta}>
                  {item.studentEmail ?? ''}
                  {item.studentDepartment ? ` • ${item.studentDepartment}` : ''}
                  {item.studentCgpa !== undefined ? ` • CGPA ${item.studentCgpa}` : ''}
                </Text>
              )}

              {item.coverNote ? (
                <Text style={styles.note} numberOfLines={2}>
                  {item.coverNote}
                </Text>
              ) : null}

              <View style={styles.footerRow}>
                <View style={styles.metaWrap}>
                  <Ionicons name="calendar-outline" size={12} color="#64748b" />
                  <Text style={styles.meta}>
                    {new Date(item.updatedAt).toLocaleDateString()}
                  </Text>
                </View>

                <View style={styles.footerActions}>
                  {item.resumeDocId && (
                    <Pressable
                      style={styles.resumeBtn}
                      onPress={() => void handleViewResume(item.resumeDocId!, item.applicationId)}
                    >
                      <Ionicons name="document-text-outline" size={13} color="#4338ca" />
                      <Text style={styles.resumeBtnText}>Resume</Text>
                    </Pressable>
                  )}

                  {!isPending && (
                    <Pressable style={styles.resumeBtn} onPress={() => setWorkflowTarget(item)}>
                      <Ionicons name="videocam-outline" size={13} color="#4338ca" />
                      <Text style={styles.resumeBtnText}>
                        {isStaff ? 'Rounds / Offer' : 'Rounds'}
                      </Text>
                    </Pressable>
                  )}

                  {!isPending && (user?.role === 'STUDENT' || user?.role === 'RECRUITER') && (
                    <Pressable
                      style={styles.resumeBtn}
                      onPress={() =>
                        router.push({
                          pathname: '/chat/[applicationId]',
                          params: { applicationId: item.applicationId, title: primaryTitle }
                        })
                      }
                    >
                      <Ionicons name="chatbubbles-outline" size={13} color="#4338ca" />
                      <Text style={styles.resumeBtnText}>Chat</Text>
                    </Pressable>
                  )}

                  {!isStaff && WITHDRAWABLE_STATUSES.has(item.status) && !isPending && (
                    <Pressable
                      style={styles.dangerBtn}
                      onPress={() => confirmWithdraw(item)}
                    >
                      <Text style={styles.dangerBtnText}>Withdraw</Text>
                    </Pressable>
                  )}
                </View>
              </View>

              {isStaff && (item.status === 'APPLIED' || item.status === 'UNDER_REVIEW') && (
                <View style={styles.staffActionRow}>
                  <Pressable
                    style={styles.shortlistBtn}
                    onPress={() => void handleStatusUpdate(item.applicationId, 'SHORTLISTED')}
                  >
                    <Text style={styles.shortlistText}>Shortlist</Text>
                  </Pressable>
                  <Pressable
                    style={styles.rejectBtn}
                    onPress={() => void handleStatusUpdate(item.applicationId, 'REJECTED')}
                  >
                    <Text style={styles.rejectText}>Reject</Text>
                  </Pressable>
                </View>
              )}
            </Pressable>
          );
        }}
      />

      <ApplicationWorkflowModal
        visible={Boolean(workflowTarget)}
        application={workflowTarget}
        role={user?.role}
        idToken={idToken}
        onClose={() => setWorkflowTarget(null)}
        onUpdated={loadApps}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 14, backgroundColor: '#f1f5f9' },
  driveSelectorWrap: { marginBottom: 12 },
  selectorLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  driveChips: { gap: 8 },
  driveChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1'
  },
  driveChipActive: { backgroundColor: '#4f46e5', borderColor: '#4f46e5' },
  driveChipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  driveChipTextActive: { color: '#ffffff' },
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
  staffMeta: { fontSize: 11, color: '#475569', marginTop: 4 },
  note: { fontSize: 12, color: '#475569', marginTop: 6 },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    gap: 6
  },
  metaWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { fontSize: 11, color: '#64748b' },
  footerActions: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  resumeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#eef2ff',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8
  },
  resumeBtnText: { fontSize: 11, fontWeight: '700', color: '#4338ca' },
  dangerBtn: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8
  },
  dangerBtnText: { fontSize: 11, fontWeight: '700', color: '#be123c' },
  staffActionRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  shortlistBtn: {
    flex: 1,
    backgroundColor: '#4f46e5',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center'
  },
  shortlistText: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
  rejectBtn: {
    flex: 1,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center'
  },
  rejectText: { fontSize: 12, fontWeight: '700', color: '#be123c' },
  emptyBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48, gap: 6 },
  errorText: { color: '#be123c', fontSize: 12, marginBottom: 8 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#334155', marginTop: 6 },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center' }
});
