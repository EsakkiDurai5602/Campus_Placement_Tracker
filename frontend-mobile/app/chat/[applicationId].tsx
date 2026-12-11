import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';
import { connectMobileRealtime } from '../../src/services/wsClient';
import type { ChatMessage } from '../../src/types/domain';

export default function MobileApplicationChatScreen() {
  const { applicationId, title } = useLocalSearchParams<{ applicationId: string; title?: string }>();
  const { user, idToken, isOnline } = useMobileAuth();
  const router = useRouter();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<FlatList<ChatMessage> | null>(null);

  const loadMessages = useCallback(async () => {
    if (!idToken || !applicationId || !isOnline) {
      setLoading(false);
      return;
    }
    try {
      const res = await mobileApiRequest<ChatMessage[]>(
        `/applications/${applicationId}/messages`,
        { token: idToken }
      );
      setMessages(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load messages.');
    } finally {
      setLoading(false);
    }
  }, [idToken, applicationId, isOnline]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    if (!idToken || !applicationId) return;
    return connectMobileRealtime(idToken, (evt) => {
      if (evt.type === 'CHAT_MESSAGE' && evt.applicationId === applicationId) {
        void loadMessages();
      }
    });
  }, [idToken, applicationId, loadMessages]);

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || !idToken || !applicationId || !isOnline) return;
    setSending(true);
    setError(null);
    try {
      const res = await mobileApiRequest<ChatMessage>(
        `/applications/${applicationId}/messages`,
        {
          method: 'POST',
          token: idToken,
          body: { body: trimmed }
        }
      );
      setDraft('');
      setMessages((prev) =>
        prev.some((m) => m.messageId === res.data.messageId) ? prev : [...prev, res.data]
      );
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topBar}>
          <Pressable style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={18} color="#334155" />
            <Text style={styles.backText}>Back</Text>
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>
            {title ?? 'Application Chat'}
          </Text>
          <Pressable onPress={() => void loadMessages()} hitSlop={8}>
            <Ionicons name="refresh" size={18} color="#4f46e5" />
          </Pressable>
        </View>

        {error && <Text style={styles.errText}>{error}</Text>}

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#4f46e5" />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.messageId}
            contentContainerStyle={styles.listContent}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
            ListEmptyComponent={
              <Text style={styles.emptyText}>
                No messages yet. Say hello to start chatting.
              </Text>
            }
            renderItem={({ item }) => {
              const mine = item.senderUserId === user?.userId;
              return (
                <View style={[styles.bubbleWrap, mine ? styles.bubbleRight : styles.bubbleLeft]}>
                  <Text style={styles.senderMeta}>
                    {mine ? 'You' : `${item.senderName} (${item.senderRole})`} •{' '}
                    {new Date(item.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </Text>
                  <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther]}>
                    <Text style={mine ? styles.bubbleTextMine : styles.bubbleTextOther}>
                      {item.body}
                    </Text>
                  </View>
                </View>
              );
            }}
          />
        )}

        <View style={styles.composer}>
          <TextInput
            style={styles.input}
            placeholder="Type a message..."
            placeholderTextColor="#94a3b8"
            maxLength={2000}
            value={draft}
            onChangeText={setDraft}
          />
          <Pressable
            style={[styles.sendBtn, (!draft.trim() || sending || !isOnline) && styles.sendDisabled]}
            onPress={() => void handleSend()}
            disabled={!draft.trim() || sending || !isOnline}
          >
            {sending ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Ionicons name="send" size={18} color="#ffffff" />
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f1f5f9' },
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 8
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  backText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  title: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '800', color: '#0f172a' },
  errText: {
    fontSize: 12,
    color: '#be123c',
    fontWeight: '600',
    paddingHorizontal: 16,
    paddingTop: 8
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { padding: 16, gap: 10 },
  emptyText: { textAlign: 'center', color: '#64748b', marginTop: 40, fontSize: 13 },
  bubbleWrap: { maxWidth: '82%' },
  bubbleRight: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  bubbleLeft: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  senderMeta: { fontSize: 10, color: '#64748b', marginBottom: 3 },
  bubble: { borderRadius: 16, paddingHorizontal: 13, paddingVertical: 9 },
  bubbleMine: { backgroundColor: '#4f46e5' },
  bubbleOther: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0' },
  bubbleTextMine: { fontSize: 14, color: '#ffffff', lineHeight: 19 },
  bubbleTextOther: { fontSize: 14, color: '#0f172a', lineHeight: 19 },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0'
  },
  input: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 14,
    color: '#0f172a'
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#4f46e5',
    alignItems: 'center',
    justifyContent: 'center'
  },
  sendDisabled: { opacity: 0.5 }
});
