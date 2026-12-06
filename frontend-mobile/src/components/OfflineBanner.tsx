import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMobileAuth } from '../auth/MobileAuthContext';

export function OfflineBanner({ onManualSync: _onManualSync }: { onManualSync?: () => void }) {
  const { isOnline, lastSyncedAt } = useMobileAuth();

  if (isOnline) {
    return null;
  }

  return (
    <View style={styles.banner}>
      <View style={styles.iconWrap}>
        <Ionicons name="cloud-offline-outline" size={18} color="#b45309" />
      </View>
      <View style={styles.textWrap}>
        <Text style={styles.title}>Offline Mode • Showing Cached Data</Text>
        <Text style={styles.sub}>
          Last synced: {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Never'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    marginBottom: 12,
    borderWidth: 1,
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a'
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fef3c7'
  },
  textWrap: { flex: 1 },
  title: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 11, color: '#475569', marginTop: 1 }
});
