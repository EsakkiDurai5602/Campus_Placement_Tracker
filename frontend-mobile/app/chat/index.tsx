import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';
import { connectMobileRealtime } from '../../src/services/wsClient';
import type { ChatConversation } from '../../src/types/domain';

export default function MobileChatInboxScreen() {
  const { user, idToken, isOnline } = useMobileAuth();
  const router = useRouter();
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadConversations = useCallback(async () => {
    if (!idToken || !isOnline) return;
    setLoading(true);
    setError(null);
    try {
      const res = await mobileApiRequest<ChatConversation[]>('/chat/conversations', {
        token: idToken
      });
      setConversations(res.data);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load chat threads.');
    } finally {
      setLoading(false);
    }
  }, [idToken, isOnline]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (!idToken) return;
    return connectMobileRealtime(idToken, (evt) => {
      if (evt.type === 'CHAT_MESSAGE') {
        void loadConversations();
      }
    });
  }, [idToken, loadConversations]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <Pressable style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={18} color="#334155" />
            <Text style={styles.backText}>Back</Text>
          </Pressable>
          <Text style={styles.title}>Messages</Text>
          <View style={{ width: 52 }} />
        </View>

        <OfflineBanner />
        {error && <Text style={styles.errText}>{error}</Text>}

        {loading && conversations.length === 0 ? (
          <ActivityIndicator color="#4f46e5" style={{ marginTop: 32 }} />
        ) : (
          <FlatList
            data={conversations}
            keyExtractor={(item) => item.applicationId}
            refreshControl={
              <RefreshControl
                refreshing={loading}
                onRefresh={loadConversations}
                tintColor="#4f46e5"
              />
            }
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Ionicons name="chatbubbles-outline" size={38} color="#94a3b8" />
                <Text style={styles.emptyTitle}>No chat conversations yet</Text>
                <Text style={styles.emptySub}>
                  {user?.role === 'RECRUITER'
                    ? 'Students who apply to your assigned drives appear here.'
                    : 'Apply to a placement drive to chat with its assigned recruiter.'}
                </Text>
              </View>
            }
            renderItem={({ item }) => (
              <Pressable
                style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                onPress={() =>
                  router.push({
                    pathname: '/chat/[applicationId]',
                    params: {
                      applicationId: item.applicationId,
                      title:
                        user?.role === 'RECRUITER'
                          ? item.studentName
                          : `${item.companyName} — ${item.roleTitle}`
                    }
                  })
                }
              >
                <View style={styles.rowBetween}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {user?.role === 'RECRUITER' ? item.studentName : item.companyName}
                  </Text>
                  <Text style={styles.statusPill}>{item.applicationStatus}</Text>
                </View>
                <Text style={styles.cardSub} numberOfLines={1}>
                  {user?.role === 'RECRUITER'
                    ? `${item.companyName} — ${item.roleTitle}`
                    : item.roleTitle}
                </Text>
                <Text style={styles.snippet} numberOfLines={1}>
                  {item.lastMessage
                    ? `${item.lastMessage.senderName}: ${item.lastMessage.body}`
                    : 'Tap to start messaging'}
                </Text>
              </Pressable>
            )}
          />
        )}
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
  errText: { fontSize: 12, color: '#be123c', fontWeight: '600', marginBottom: 8 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  pressed: { backgroundColor: '#f8fafc' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: '#0f172a' },
  statusPill: {
    fontSize: 10,
    fontWeight: '800',
    backgroundColor: '#e0e7ff',
    color: '#3730a3',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99
  },
  cardSub: { fontSize: 12, fontWeight: '600', color: '#4338ca', marginTop: 2 },
  snippet: { fontSize: 12, color: '#64748b', marginTop: 6 },
  emptyBox: { alignItems: 'center', paddingVertical: 48, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#334155', marginTop: 6 },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center', paddingHorizontal: 20 }
});
