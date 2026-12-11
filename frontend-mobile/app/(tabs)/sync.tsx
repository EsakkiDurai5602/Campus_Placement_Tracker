import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';
import type { OutboxCommand } from '../../src/types/domain';

export default function SyncAndAccountScreen() {
  const { user, idToken, isOnline, lastSyncedAt, triggerSync, refreshProfile, logout, store } =
    useMobileAuth();
  const router = useRouter();
  const [outbox, setOutbox] = useState<OutboxCommand[]>([]);
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordOtp, setPasswordOtp] = useState('');
  const [passwordResetToken, setPasswordResetToken] = useState('');
  const [passwordStep, setPasswordStep] = useState<'REQUEST_OTP' | 'VERIFY_OTP' | 'SET_PASSWORD'>(
    'REQUEST_OTP'
  );
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadOutbox = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
    try {
      setOutbox(await store.listOutbox(user.userId));
    } finally {
      setRefreshing(false);
    }
  }, [user, store]);

  useEffect(() => {
    void loadOutbox();
  }, [loadOutbox]);

  useEffect(() => {
    if (user?.fullName) setFullName(user.fullName);
  }, [user?.fullName]);

  const handleSaveName = async () => {
    if (!idToken || !fullName.trim()) return;
    setStatusMsg(null);
    try {
      await mobileApiRequest('/users/me', {
        method: 'PATCH',
        token: idToken,
        body: { fullName: fullName.trim() }
      });
      await refreshProfile();
      setEditing(false);
      setStatusMsg('Profile updated.');
    } catch (err) {
      setStatusMsg(err instanceof MobileApiError ? err.message : 'Unable to update profile.');
    }
  };

  const handleRequestPasswordOtp = async () => {
    if (!user?.email) {
      setStatusMsg('Unable to verify your account email.');
      return;
    }
    setPasswordBusy(true);
    setStatusMsg(null);
    try {
      await mobileApiRequest('/auth/password/forgot', {
        method: 'POST',
        body: { email: user.email }
      });
      setPasswordOtp('');
      setPasswordStep('VERIFY_OTP');
      setStatusMsg(`If an account exists for ${user.email}, a verification code is on its way.`);
    } catch (err) {
      setStatusMsg(err instanceof MobileApiError ? err.message : 'Unable to send a verification code.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleVerifyPasswordOtp = async () => {
    if (!user?.email || !/^\d{6,8}$/.test(passwordOtp.trim())) {
      setStatusMsg('Enter the 6 to 8 digit code sent to your email.');
      return;
    }
    setPasswordBusy(true);
    setStatusMsg(null);
    try {
      const response = await mobileApiRequest<{ resetToken: string }>(
        '/auth/password/verify-otp',
        {
          method: 'POST',
          body: { email: user.email, otp: passwordOtp.trim() }
        }
      );
      setPasswordResetToken(response.data.resetToken);
      setPasswordStep('SET_PASSWORD');
    } catch (err) {
      setStatusMsg(err instanceof MobileApiError ? err.message : 'Invalid or expired verification code.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleSetPassword = async () => {
    if (
      newPassword.length < 8 ||
      newPassword.length > 128 ||
      !/[a-z]/.test(newPassword) ||
      !/[A-Z]/.test(newPassword) ||
      !/\d/.test(newPassword) ||
      !/[^A-Za-z0-9\s]/.test(newPassword)
    ) {
      setStatusMsg('Use 8–128 characters with uppercase and lowercase letters, a number, and a special character.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setStatusMsg('Passwords do not match.');
      return;
    }
    if (!idToken || !passwordResetToken) {
      setStatusMsg('Verify your email code before saving a password.');
      return;
    }
    setPasswordBusy(true);
    setStatusMsg(null);
    try {
      await mobileApiRequest('/auth/password/set', {
        method: 'POST',
        token: idToken,
        body: { resetToken: passwordResetToken, newPassword }
      });
      setNewPassword('');
      setConfirmPassword('');
      setPasswordOtp('');
      setPasswordResetToken('');
      setPasswordStep('REQUEST_OTP');
      setPwdOpen(false);
      setStatusMsg('Password updated after email verification.');
    } catch (err) {
      setStatusMsg(err instanceof MobileApiError ? err.message : 'Unable to save password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const cancelPasswordChange = () => {
    setPasswordOtp('');
    setPasswordResetToken('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordStep('REQUEST_OTP');
    setPwdOpen(false);
    setStatusMsg(null);
  };

  const initials = (user?.fullName ?? 'PT').slice(0, 2).toUpperCase();

  return (
    <View style={styles.container}>
      <OfflineBanner onManualSync={loadOutbox} />

      <View style={styles.card}>
        <View style={styles.profileRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={styles.profileInfo}>
            <Text style={styles.name}>{user?.fullName ?? 'PlaceTrack User'}</Text>
            <View style={styles.emailRow}>
              <Ionicons name="mail-outline" size={13} color="#64748b" />
              <Text style={styles.email} numberOfLines={1}>
                {user?.email}
              </Text>
            </View>
            <View style={styles.pillsRow}>
              <View style={styles.rolePill}>
                <Ionicons name="shield-checkmark-outline" size={12} color="#4338ca" />
                <Text style={styles.roleText}>
                  {user?.role === 'TPO' ? 'TPO ADMIN' : user?.role}
                </Text>
              </View>
              {user?.department && (
                <Text style={styles.extraMeta}>
                  {user.department} {user.cgpa !== undefined ? `• CGPA ${user.cgpa}` : ''}
                </Text>
              )}
            </View>
          </View>
          {isOnline && (
            <Pressable style={styles.editIconBtn} onPress={() => setEditing((v) => !v)}>
              <Ionicons name={editing ? 'close' : 'create-outline'} size={18} color="#4f46e5" />
            </Pressable>
          )}
        </View>

        {editing && (
          <View style={styles.editWrap}>
            <TextInput
              style={styles.input}
              value={fullName}
              onChangeText={setFullName}
              placeholder="Full Name"
            />
            <Pressable style={styles.saveBtn} onPress={() => void handleSaveName()}>
              <Text style={styles.btnText}>Save</Text>
            </Pressable>
          </View>
        )}

        {statusMsg && <Text style={styles.statusMsg}>{statusMsg}</Text>}

        <Text style={styles.syncMeta}>
          Last synced: {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Never'}
        </Text>

        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [styles.syncBtn, pressed && styles.pressed]}
            onPress={() => void triggerSync().then(loadOutbox)}
          >
            <Ionicons name="sync" size={16} color="#ffffff" />
            <Text style={styles.btnText}>Sync Now</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.logoutBtn, pressed && styles.pressed]}
            onPress={() => {
              void logout().then(() => router.replace('/(auth)/login'));
            }}
          >
            <Ionicons name="log-out-outline" size={16} color="#ffffff" />
            <Text style={styles.btnText}>Sign Out</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.quickLinksRow}>
        <Pressable
          style={({ pressed }) => [styles.quickLinkCard, pressed && styles.pressed]}
          onPress={() => router.push('/notifications')}
        >
          <Ionicons name="notifications-outline" size={18} color="#4f46e5" />
          <Text style={styles.quickLinkText}>Notifications</Text>
        </Pressable>
        {(user?.role === 'STUDENT' || user?.role === 'RECRUITER') && (
          <Pressable
            style={({ pressed }) => [styles.quickLinkCard, pressed && styles.pressed]}
            onPress={() => router.push('/chat')}
          >
            <Ionicons name="chatbubbles-outline" size={18} color="#4f46e5" />
            <Text style={styles.quickLinkText}>Messages</Text>
          </Pressable>
        )}
        {(user?.role === 'STUDENT' || user?.role === 'TPO') && (
          <Pressable
            style={({ pressed }) => [styles.quickLinkCard, pressed && styles.pressed]}
            onPress={() => router.push('/(tabs)/payments')}
          >
            <Ionicons name="card-outline" size={18} color="#4f46e5" />
            <Text style={styles.quickLinkText}>Plans</Text>
          </Pressable>
        )}
      </View>

      {isOnline && (
        <View style={styles.pwdCard}>
          <Pressable
            style={styles.pwdToggle}
            onPress={() => {
              if (pwdOpen) {
                cancelPasswordChange();
              } else {
                setPwdOpen(true);
              }
            }}
          >
            <Ionicons name="lock-closed-outline" size={16} color="#4f46e5" />
            <Text style={styles.pwdToggleText}>Set / Update Login Password</Text>
            <Ionicons name={pwdOpen ? 'chevron-up' : 'chevron-down'} size={16} color="#64748b" />
          </Pressable>
          {pwdOpen && (
            <View style={styles.passwordFlow}>
              <Text style={styles.passwordHint}>
                Verify a fresh code sent to {user?.email} before setting or changing your password.
              </Text>
              {passwordStep === 'REQUEST_OTP' ? (
                <Pressable
                  style={styles.saveBtn}
                  onPress={() => void handleRequestPasswordOtp()}
                  disabled={passwordBusy}
                >
                  <Text style={styles.btnText}>
                    {passwordBusy ? 'Sending...' : 'Send verification code'}
                  </Text>
                </Pressable>
              ) : passwordStep === 'VERIFY_OTP' ? (
                <>
                  <TextInput
                    style={styles.input}
                    value={passwordOtp}
                    onChangeText={setPasswordOtp}
                    keyboardType="number-pad"
                    autoComplete="one-time-code"
                    placeholder="Email verification code"
                  />
                  <View style={styles.passwordButtons}>
                    <Pressable style={styles.cancelBtn} onPress={cancelPasswordChange}>
                      <Text style={styles.cancelBtnText}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      style={styles.saveBtn}
                      onPress={() => void handleVerifyPasswordOtp()}
                      disabled={passwordBusy}
                    >
                      <Text style={styles.btnText}>
                        {passwordBusy ? 'Verifying...' : 'Verify code'}
                      </Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <>
                  <TextInput
                    style={styles.input}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry
                    autoCapitalize="none"
                    autoComplete="new-password"
                    placeholder="New strong password"
                  />
                  <TextInput
                    style={styles.input}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry
                    autoCapitalize="none"
                    autoComplete="new-password"
                    placeholder="Confirm new password"
                  />
                  <View style={styles.passwordButtons}>
                    <Pressable style={styles.cancelBtn} onPress={cancelPasswordChange}>
                      <Text style={styles.cancelBtnText}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      style={styles.saveBtn}
                      onPress={() => void handleSetPassword()}
                      disabled={passwordBusy}
                    >
                      <Text style={styles.btnText}>
                        {passwordBusy ? 'Saving...' : 'Save Password'}
                      </Text>
                    </Pressable>
                  </View>
                </>
              )}
            </View>
          )}
        </View>
      )}

      <View style={styles.sectionHeader}>
        <Ionicons name="server-outline" size={16} color="#334155" />
        <Text style={styles.sectionTitle}>Pending Offline Actions ({outbox.length})</Text>
      </View>

      <FlatList
        data={outbox}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={loadOutbox} tintColor="#4f46e5" />
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="checkmark-done-circle-outline" size={36} color="#94a3b8" />
            <Text style={styles.emptyTitle}>Everything Synced</Text>
            <Text style={styles.emptySub}>Pull down anytime to check pending items.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.outboxItem}>
            <View style={styles.outboxTop}>
              <Text style={styles.op}>{item.operationType}</Text>
              <Text style={styles.opBadge}>{item.status}</Text>
            </View>
            <View style={styles.metaRow}>
              <Ionicons name="key-outline" size={12} color="#64748b" />
              <Text style={styles.meta}>
                Retries: {item.retryCount} • Key: {item.idempotencyKey.slice(0, 12)}
              </Text>
            </View>
            {item.lastError && <Text style={styles.err}>{item.lastError}</Text>}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 14, backgroundColor: '#f1f5f9' },
  card: {
    backgroundColor: '#ffffff',
    padding: 16,
    borderRadius: 16,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#4f46e5',
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarText: { fontSize: 18, fontWeight: '800', color: '#ffffff' },
  profileInfo: { flex: 1 },
  name: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  emailRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  email: { fontSize: 12, color: '#475569', flex: 1 },
  pillsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#eef2ff',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99
  },
  roleText: { fontSize: 10, fontWeight: '800', color: '#4338ca' },
  extraMeta: { fontSize: 11, color: '#64748b', fontWeight: '600' },
  editIconBtn: { padding: 8, borderRadius: 10, backgroundColor: '#eef2ff' },
  editWrap: { flexDirection: 'row', gap: 8, marginTop: 12 },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13
  },
  saveBtn: {
    backgroundColor: '#4f46e5',
    paddingHorizontal: 14,
    borderRadius: 10,
    justifyContent: 'center'
  },
  statusMsg: { marginTop: 8, fontSize: 12, color: '#047857', fontWeight: '600' },
  syncMeta: { fontSize: 11, color: '#64748b', marginTop: 12 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  syncBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: '#4f46e5',
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  logoutBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: '#e11d48',
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pressed: { opacity: 0.85 },
  btnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  outboxItem: {
    backgroundColor: '#ffffff',
    padding: 13,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  outboxTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  op: { fontSize: 13, fontWeight: '700', color: '#1e293b' },
  opBadge: {
    fontSize: 10,
    fontWeight: '700',
    backgroundColor: '#fef3c7',
    color: '#92400e',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  meta: { fontSize: 11, color: '#64748b' },
  err: { fontSize: 11, color: '#be123c', marginTop: 6 },
  emptyBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 6 },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: '#334155' },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center' },
  quickLinksRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  quickLinkCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingVertical: 11
  },
  quickLinkText: { fontSize: 13, fontWeight: '700', color: '#1e293b' },
  pwdCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14
  },
  pwdToggle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pwdToggleText: { flex: 1, fontSize: 13, fontWeight: '700', color: '#0f172a' },
  passwordFlow: { gap: 10, marginTop: 12 },
  passwordHint: { fontSize: 12, color: '#64748b', lineHeight: 17 },
  passwordButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#f1f5f9'
  },
  cancelBtnText: { color: '#334155', fontWeight: '700', fontSize: 13 }
});
