import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import type { OutboxCommand } from '../../src/types/domain';

export default function SyncAndAccountScreen() {
  const { user, triggerSync, logout, store } = useMobileAuth();
  const router = useRouter();
  const [outbox, setOutbox] = useState<OutboxCommand[]>([]);

  const loadOutbox = useCallback(async () => {
    if (!user) return;
    setOutbox(await store.listOutbox(user.userId));
  }, [user, store]);

  useEffect(() => {
    void loadOutbox();
  }, [loadOutbox]);

  return (
    <View style={styles.container}>
      <OfflineBanner onManualSync={loadOutbox} />
      <View style={styles.card}>
        <Text style={styles.name}>{user?.fullName}</Text>
        <Text style={styles.role}>{user?.email} • {user?.role}</Text>
        <View style={styles.actions}>
          <Pressable style={styles.syncBtn} onPress={() => void triggerSync().then(loadOutbox)}>
            <Text style={styles.btnText}>Retry Sync Queue</Text>
          </Pressable>
          <Pressable
            style={styles.logoutBtn}
            onPress={() => {
              void logout().then(() => router.replace('/(auth)/login'));
            }}
          >
            <Text style={styles.btnText}>Sign Out &amp; Clear Cache</Text>
          </Pressable>
        </View>
      </View>

      <Text style={styles.sectionTitle}>SQLite Outbox Queue ({outbox.length})</Text>
      <FlatList
        data={outbox}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={<Text style={styles.empty}>No queued offline mutations.</Text>}
        renderItem={({ item }) => (
          <View style={styles.outboxItem}>
            <Text style={styles.op}>{item.operationType} — {item.status}</Text>
            <Text style={styles.meta}>Retries: {item.retryCount} • Key: {item.idempotencyKey.slice(0, 10)}</Text>
            {item.lastError && <Text style={styles.err}>{item.lastError}</Text>}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#f8fafc' },
  card: { backgroundColor: '#fff', padding: 16, borderRadius: 12, marginBottom: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  name: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  role: { fontSize: 13, color: '#475569', marginTop: 2 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  syncBtn: { flex: 1, backgroundColor: '#4f46e5', padding: 10, borderRadius: 8, alignItems: 'center' },
  logoutBtn: { flex: 1, backgroundColor: '#e11d48', padding: 10, borderRadius: 8, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 8 },
  outboxItem: { backgroundColor: '#fff', padding: 12, borderRadius: 10, marginBottom: 8, borderWidth: 1, borderColor: '#e2e8f0' },
  op: { fontSize: 13, fontWeight: '700', color: '#1e293b' },
  meta: { fontSize: 11, color: '#64748b', marginTop: 2 },
  err: { fontSize: 11, color: '#be123c', marginTop: 4 },
  empty: { textAlign: 'center', color: '#64748b', marginTop: 24 }
});
