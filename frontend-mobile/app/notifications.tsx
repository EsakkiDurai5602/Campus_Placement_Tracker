import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMobileAuth } from '../src/auth/MobileAuthContext';
import { OfflineBanner } from '../src/components/OfflineBanner';
import { PaginationFooter } from '../src/components/PaginationFooter';
import { mobileApiRequest, MobileApiError } from '../src/services/apiClient';
import type { NotificationItem, OutboxCommand } from '../src/types/domain';

function makeUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `notif-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export default function MobileNotificationsScreen() {
  const { user, idToken, isOnline, store } = useMobileAuth();
  const router = useRouter();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    setNextCursor(undefined);
    setStatusMsg(null);
    try {
      if (isOnline && idToken) {
        const res = await mobileApiRequest<NotificationItem[]>('/notifications?limit=30', {
          token: idToken
        });
        await store.saveNotifications(user.userId, res.data, new Date().toISOString());
        setItems(res.data);
        setNextCursor(res.meta.nextCursor);
      } else {
        setItems(await store.getCachedNotifications(user.userId));
      }
    } catch {
      setItems(await store.getCachedNotifications(user.userId));
    } finally {
      setRefreshing(false);
    }
  }, [user, idToken, isOnline, store]);

  const loadMoreNotifications = async () => {
    if (!user || !idToken || !isOnline || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setStatusMsg(null);
    try {
      const params = new URLSearchParams({ limit: '30', cursor: nextCursor });
      const res = await mobileApiRequest<NotificationItem[]>(`/notifications?${params.toString()}`, {
        token: idToken
      });
      await store.saveNotifications(user.userId, res.data, new Date().toISOString());
      setItems((current) => {
        const existing = new Set(current.map((item) => item.notificationId));
        return [...current, ...res.data.filter((item) => !existing.has(item.notificationId))];
      });
      setNextCursor(res.meta.nextCursor);
    } catch (err) {
      setStatusMsg(err instanceof MobileApiError ? err.message : 'Unable to load more notifications.');
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const handleMarkRead = async (notif: NotificationItem) => {
    if (!user || notif.read) return;
    setStatusMsg(null);
    const optimistic = items.map((n) =>
      n.notificationId === notif.notificationId ? { ...n, read: true } : n
    );
    setItems(optimistic);
    await store.saveNotifications(user.userId, optimistic, new Date().toISOString());

    if (isOnline && idToken) {
      try {
        await mobileApiRequest(`/notifications/${notif.notificationId}/read`, {
          method: 'PATCH',
          token: idToken
        });
        return;
      } catch (err) {
        if (err instanceof MobileApiError && err.statusCode < 500) {
          setStatusMsg(err.message);
          return;
        }
      }
    }

    const cmd: OutboxCommand = {
      id: makeUuid(),
      actorUserId: user.userId,
      entityId: notif.notificationId,
      operationType: 'MARK_NOTIFICATION_READ',
      endpoint: `/notifications/${notif.notificationId}/read`,
      method: 'PATCH',
      payloadJson: JSON.stringify({}),
      idempotencyKey: makeUuid(),
      status: 'PENDING_SYNC',
      retryCount: 0,
      nextRetryAt: 0,
      lastError: null,
      createdAt: new Date().toISOString(),
      schemaVersion: 1
    };
    await store.enqueueOutbox(cmd);
    setStatusMsg('Queued read receipt offline. It will sync automatically.');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <Pressable style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={18} color="#334155" />
            <Text style={styles.backText}>Back</Text>
          </Pressable>
          <Text style={styles.title}>Notifications</Text>
          <View style={{ width: 52 }} />
        </View>

        <OfflineBanner onManualSync={loadNotifications} />

        {statusMsg && <Text style={styles.statusMsg}>{statusMsg}</Text>}

        <FlatList
          data={items}
          keyExtractor={(item) => item.notificationId}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={loadNotifications}
              tintColor="#4f46e5"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="notifications-off-outline" size={38} color="#94a3b8" />
              <Text style={styles.emptyTitle}>All caught up</Text>
              <Text style={styles.emptySub}>
                Drive updates, interview rounds, and offer notices appear here.
              </Text>
            </View>
          }
          ListFooterComponent={
            <PaginationFooter
              hasMore={Boolean(nextCursor)}
              loading={loadingMore}
              onLoadMore={() => void loadMoreNotifications()}
              label="Load More Notifications"
            />
          }
          renderItem={({ item }) => (
            <View style={[styles.card, !item.read && styles.unreadCard]}>
              <View style={styles.cardRow}>
                <Text style={styles.cardTitle}>{item.title}</Text>
                {!item.read && (
                  <Pressable
                    style={styles.readBtn}
                    onPress={() => void handleMarkRead(item)}
                  >
                    <Ionicons name="checkmark" size={14} color="#4338ca" />
                    <Text style={styles.readBtnText}>Mark Read</Text>
                  </Pressable>
                )}
              </View>
              <Text style={styles.cardBody}>{item.message}</Text>
              <Text style={styles.meta}>{new Date(item.createdAt).toLocaleString()}</Text>
            </View>
          )}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f1f5f9' },
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 8 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  backText: { fontSize: 14, fontWeight: '700', color: '#334155' },
  title: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  statusMsg: { fontSize: 12, fontWeight: '600', color: '#92400e', marginBottom: 8 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  unreadCard: {
    borderColor: '#c7d2fe',
    backgroundColor: '#eef2ff'
  },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: '#0f172a' },
  readBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8
  },
  readBtnText: { fontSize: 11, fontWeight: '700', color: '#4338ca' },
  cardBody: { fontSize: 13, color: '#334155', marginTop: 6, lineHeight: 18 },
  meta: { fontSize: 11, color: '#64748b', marginTop: 8 },
  emptyBox: { alignItems: 'center', paddingVertical: 48, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#334155', marginTop: 6 },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center' }
});
