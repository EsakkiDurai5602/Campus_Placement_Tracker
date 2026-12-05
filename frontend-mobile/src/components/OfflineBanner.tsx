import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMobileAuth } from '../auth/MobileAuthContext';

export function OfflineBanner({ onManualSync }: { onManualSync?: () => void }) {
  const { isOnline, lastSyncedAt, triggerSync } = useMobileAuth();

  return (
    <View style={[styles.banner, isOnline ? styles.online : styles.offline]}>
      <View style={styles.textWrap}>
        <Text style={styles.title}>
          {isOnline ? 'Online' : 'Offline Mode — Showing Cached SQLite Data'}
        </Text>
        <Text style={styles.sub}>
          Last synced: {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Never'}
        </Text>
      </View>
      {isOnline && (
        <Pressable
          onPress={() => {
            void triggerSync().then(() => onManualSync?.());
          }}
          style={styles.btn}
        >
          <Text style={styles.btnText}>Sync</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    marginBottom: 12
  },
  online: { backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#a7f3d0' },
  offline: { backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a' },
  textWrap: { flex: 1 },
  title: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 11, color: '#475569', marginTop: 2 },
  btn: { backgroundColor: '#4f46e5', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  btnText: { color: '#ffffff', fontSize: 12, fontWeight: '600' }
});
