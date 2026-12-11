import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';

type AuthMethod = 'PASSWORD' | 'OTP';
type PasswordResetStep = 'NONE' | 'REQUEST' | 'VERIFY_OTP' | 'SET_PASSWORD';

export default function MobileLoginScreen() {
  const router = useRouter();
  const { user, loading, signInWithTokens } = useMobileAuth();
  const [method, setMethod] = useState<AuthMethod>('PASSWORD');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [session, setSession] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [resetStep, setResetStep] = useState<PasswordResetStep>('NONE');
  const [resetOtp, setResetOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      router.replace('/(tabs)/drives');
    }
  }, [loading, user, router]);

  if (loading || user) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={[styles.flex, { alignItems: 'center', justifyContent: 'center' }]}>
          <ActivityIndicator size="large" color="#4f46e5" />
        </View>
      </SafeAreaView>
    );
  }

  const handlePasswordLogin = async () => {
    if (!email.trim() || !password) {
      setError('Enter your email address and password.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await mobileApiRequest<{ idToken: string; refreshToken?: string }>(
        '/auth/login/password',
        {
          method: 'POST',
          body: { email: email.trim().toLowerCase(), password }
        }
      );
      await signInWithTokens(res.data);
      router.replace('/(tabs)/drives');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Invalid email or password.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartOtp = async () => {
    if (!email.trim()) {
      setError('Enter your registered email address.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await mobileApiRequest<{ session: string }>('/auth/login/start', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() }
      });
      setSession(res.data.session);
      setOtp('');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!session) return;
    setError(null);
    setBusy(true);
    try {
      const res = await mobileApiRequest<{ idToken: string; refreshToken?: string }>(
        '/auth/login/verify',
        {
          method: 'POST',
          body: { email: email.trim().toLowerCase(), session, otp: otp.trim() }
        }
      );
      await signInWithTokens(res.data);
      router.replace('/(tabs)/drives');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Invalid or expired OTP.');
    } finally {
      setBusy(false);
    }
  };

  const closePasswordReset = () => {
    setResetStep('NONE');
    setResetOtp('');
    setResetToken('');
    setNewPassword('');
    setConfirmNewPassword('');
    setError(null);
  };

  const handleRequestPasswordReset = async () => {
    if (!email.trim()) {
      setError('Enter your registered email address.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await mobileApiRequest('/auth/password/forgot', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() }
      });
      setResetStep('VERIFY_OTP');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to send a reset code.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyPasswordResetOtp = async () => {
    if (!/^\d{6,8}$/.test(resetOtp.trim())) {
      setError('Enter the 6 to 8 digit reset code.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const response = await mobileApiRequest<{ resetToken: string }>(
        '/auth/password/verify-otp',
        {
          method: 'POST',
          body: { email: email.trim().toLowerCase(), otp: resetOtp.trim() }
        }
      );
      setResetToken(response.data.resetToken);
      setResetStep('SET_PASSWORD');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Invalid or expired reset code.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompletePasswordReset = async () => {
    if (
      newPassword.length < 8 ||
      newPassword.length > 128 ||
      !/[a-z]/.test(newPassword) ||
      !/[A-Z]/.test(newPassword) ||
      !/\d/.test(newPassword) ||
      !/[^A-Za-z0-9\s]/.test(newPassword)
    ) {
      setError('Use 8–128 characters with uppercase and lowercase letters, a number, and a special character.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await mobileApiRequest('/auth/password/reset', {
        method: 'POST',
        body: {
          email: email.trim().toLowerCase(),
          resetToken,
          newPassword
        }
      });
      closePasswordReset();
      setPassword('');
      setMethod('PASSWORD');
      setError(null);
      setNotice('Password updated. Sign in using your new password.');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.brandRow}>
            <View style={styles.logoBadge}>
              <Ionicons name="school" size={26} color="#ffffff" />
            </View>
            <View>
              <Text style={styles.heading}>PlaceTrack</Text>
              <Text style={styles.tagline}>Campus Placement Portal</Text>
            </View>
          </View>

          <View style={styles.modeTabs}>
            <View style={[styles.modeTab, styles.modeTabActive]}>
              <Ionicons name="log-in-outline" size={16} color="#ffffff" />
              <Text style={[styles.modeTabText, styles.modeTabTextActive]}>Sign In</Text>
            </View>
            <Pressable
              style={styles.modeTab}
              onPress={() => router.replace('/(auth)/signup')}
              accessibilityRole="button"
            >
              <Ionicons name="person-add-outline" size={16} color="#475569" />
              <Text style={styles.modeTabText}>Sign Up</Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            {resetStep === 'NONE' && (
              <View style={styles.authMethodRow}>
                <Pressable
                  style={[styles.authMethodBtn, method === 'PASSWORD' && styles.authMethodBtnActive]}
                  onPress={() => {
                    setMethod('PASSWORD');
                    setError(null);
                    setNotice(null);
                  }}
                >
                  <Text
                    style={[
                      styles.authMethodText,
                      method === 'PASSWORD' && styles.authMethodTextActive
                    ]}
                  >
                    Password
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.authMethodBtn, method === 'OTP' && styles.authMethodBtnActive]}
                  onPress={() => {
                    setMethod('OTP');
                    setError(null);
                    setNotice(null);
                  }}
                >
                  <Text
                    style={[styles.authMethodText, method === 'OTP' && styles.authMethodTextActive]}
                  >
                    Email OTP
                  </Text>
                </Pressable>
              </View>
            )}

            <Text style={styles.cardTitle}>
              {resetStep !== 'NONE'
                ? resetStep === 'REQUEST'
                  ? 'Request a reset code'
                  : resetStep === 'VERIFY_OTP'
                  ? 'Verify reset code'
                  : 'Choose a new password'
                : method === 'PASSWORD'
                ? 'Sign in with Password'
                : session
                ? 'Enter Verification Code'
                : 'Sign in with Email OTP'}
            </Text>
            <Text style={styles.sub}>
              {resetStep !== 'NONE'
                ? resetStep === 'REQUEST'
                  ? 'We will email a one-time code if this account is registered.'
                  : resetStep === 'VERIFY_OTP'
                  ? `Enter the reset code sent to ${email.trim().toLowerCase()}.`
                  : 'Use uppercase and lowercase letters, a number, and a special character.'
                : method === 'PASSWORD'
                ? 'Enter your PlaceTrack email and password.'
                : session
                ? `Enter the 6–8 digit OTP sent to ${email.trim().toLowerCase()}`
                : 'Passwordless Amazon Cognito OTP sign-in shared across Web and Android.'}
            </Text>

            {error && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color="#be123c" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}
            {notice && (
              <View style={styles.noticeBox}>
                <Ionicons name="checkmark-circle" size={18} color="#15803d" />
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            )}

            {resetStep !== 'NONE' ? (
              <>
                {(resetStep === 'REQUEST' || resetStep === 'VERIFY_OTP') && (
                  <>
                    <Text style={styles.label}>Account email</Text>
                    <View style={styles.inputRow}>
                      <Ionicons name="mail-outline" size={18} color="#64748b" />
                      <TextInput
                        style={styles.input}
                        placeholder="student@campus.edu"
                        placeholderTextColor="#94a3b8"
                        autoCapitalize="none"
                        keyboardType="email-address"
                        editable={resetStep === 'REQUEST'}
                        value={email}
                        onChangeText={setEmail}
                      />
                    </View>
                  </>
                )}
                {resetStep === 'VERIFY_OTP' && (
                  <>
                    <Text style={styles.label}>Reset code</Text>
                    <View style={styles.inputRow}>
                      <Ionicons name="key-outline" size={18} color="#64748b" />
                      <TextInput
                        style={styles.input}
                        placeholder="Enter 6–8 digit code"
                        placeholderTextColor="#94a3b8"
                        keyboardType="number-pad"
                        value={resetOtp}
                        onChangeText={setResetOtp}
                      />
                    </View>
                  </>
                )}
                {resetStep === 'SET_PASSWORD' && (
                  <>
                    <Text style={styles.label}>New password</Text>
                    <View style={styles.inputRow}>
                      <Ionicons name="lock-closed-outline" size={18} color="#64748b" />
                      <TextInput
                        style={styles.input}
                        placeholder="New strong password"
                        placeholderTextColor="#94a3b8"
                        secureTextEntry
                        autoCapitalize="none"
                        value={newPassword}
                        onChangeText={setNewPassword}
                      />
                    </View>
                    <Text style={styles.label}>Confirm new password</Text>
                    <View style={styles.inputRow}>
                      <Ionicons name="lock-closed-outline" size={18} color="#64748b" />
                      <TextInput
                        style={styles.input}
                        placeholder="Re-enter new password"
                        placeholderTextColor="#94a3b8"
                        secureTextEntry
                        autoCapitalize="none"
                        value={confirmNewPassword}
                        onChangeText={setConfirmNewPassword}
                      />
                    </View>
                  </>
                )}
                <View style={styles.btnRow}>
                  <Pressable
                    style={styles.secondaryBtn}
                    onPress={() => {
                      if (resetStep === 'SET_PASSWORD') {
                        closePasswordReset();
                      } else if (resetStep === 'VERIFY_OTP') {
                        setResetStep('REQUEST');
                      } else {
                        closePasswordReset();
                      }
                      setError(null);
                    }}
                    disabled={busy}
                  >
                    <Ionicons name="arrow-back" size={16} color="#334155" />
                    <Text style={styles.secondaryBtnText}>
                      {resetStep === 'REQUEST' || resetStep === 'SET_PASSWORD' ? 'Cancel' : 'Back'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [styles.btn, styles.flex, pressed && styles.btnPressed]}
                    onPress={() => {
                      if (resetStep === 'REQUEST') void handleRequestPasswordReset();
                      else if (resetStep === 'VERIFY_OTP') void handleVerifyPasswordResetOtp();
                      else void handleCompletePasswordReset();
                    }}
                    disabled={busy}
                  >
                    {busy ? (
                      <ActivityIndicator color="#ffffff" size="small" />
                    ) : (
                      <>
                        <Ionicons name="shield-checkmark-outline" size={18} color="#ffffff" />
                        <Text style={styles.btnText}>
                          {resetStep === 'REQUEST'
                            ? 'Send reset code'
                            : resetStep === 'VERIFY_OTP'
                            ? 'Verify code'
                            : 'Update password'}
                        </Text>
                      </>
                    )}
                  </Pressable>
                </View>
              </>
            ) : method === 'PASSWORD' ? (
              <>
                <Text style={styles.label}>Email address</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="mail-outline" size={18} color="#64748b" />
                  <TextInput
                    style={styles.input}
                    placeholder="student@campus.edu"
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={email}
                    onChangeText={setEmail}
                  />
                </View>

                <Text style={styles.label}>Password</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="lock-closed-outline" size={18} color="#64748b" />
                  <TextInput
                    style={styles.input}
                    placeholder="Your password"
                    placeholderTextColor="#94a3b8"
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    value={password}
                    onChangeText={setPassword}
                  />
                  <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={8}>
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={18}
                      color="#64748b"
                    />
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => {
                    setResetStep('REQUEST');
                    setError(null);
                    setNotice(null);
                  }}
                  style={styles.forgotPasswordBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.forgotPasswordText}>Forgot password?</Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
                  onPress={() => void handlePasswordLogin()}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#ffffff" size="small" />
                  ) : (
                    <>
                      <Ionicons name="lock-closed-outline" size={18} color="#ffffff" />
                      <Text style={styles.btnText}>Sign In with Password</Text>
                    </>
                  )}
                </Pressable>
              </>
            ) : !session ? (
              <>
                <Text style={styles.label}>Email address</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="mail-outline" size={18} color="#64748b" />
                  <TextInput
                    style={styles.input}
                    placeholder="student@campus.edu"
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={email}
                    onChangeText={setEmail}
                  />
                </View>

                <Pressable
                  style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
                  onPress={() => void handleStartOtp()}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#ffffff" size="small" />
                  ) : (
                    <>
                      <Ionicons name="paper-plane-outline" size={18} color="#ffffff" />
                      <Text style={styles.btnText}>Send Email OTP</Text>
                    </>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.label}>One-time password</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="key-outline" size={18} color="#64748b" />
                  <TextInput
                    style={styles.input}
                    placeholder="Enter 6–8 digit OTP"
                    placeholderTextColor="#94a3b8"
                    keyboardType="number-pad"
                    value={otp}
                    onChangeText={setOtp}
                  />
                </View>

                <View style={styles.btnRow}>
                  <Pressable
                    style={styles.secondaryBtn}
                    onPress={() => {
                      setSession(null);
                      setError(null);
                    }}
                  >
                    <Ionicons name="arrow-back" size={16} color="#334155" />
                    <Text style={styles.secondaryBtnText}>Back</Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [styles.btn, styles.flex, pressed && styles.btnPressed]}
                    onPress={() => void handleVerifyOtp()}
                    disabled={busy}
                  >
                    {busy ? (
                      <ActivityIndicator color="#ffffff" size="small" />
                    ) : (
                      <>
                        <Ionicons name="shield-checkmark-outline" size={18} color="#ffffff" />
                        <Text style={styles.btnText}>Verify &amp; Sign In</Text>
                      </>
                    )}
                  </Pressable>
                </View>
              </>
            )}
          </View>

          <Link href="/(auth)/signup" asChild>
            <Pressable style={styles.linkBtn}>
              <Ionicons name="person-add-outline" size={16} color="#4f46e5" />
              <Text style={styles.linkText}>New student? Create account</Text>
            </Pressable>
          </Link>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f1f5f9' },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 22 },
  logoBadge: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#4f46e5',
    alignItems: 'center',
    justifyContent: 'center'
  },
  heading: { fontSize: 26, fontWeight: '800', color: '#0f172a', letterSpacing: -0.5 },
  tagline: { fontSize: 13, color: '#64748b', fontWeight: '500' },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: '#e2e8f0',
    borderRadius: 14,
    padding: 4,
    gap: 4,
    marginBottom: 14
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10
  },
  modeTabActive: {
    backgroundColor: '#4f46e5',
    shadowColor: '#4f46e5',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2
  },
  modeTabText: { fontSize: 14, fontWeight: '700', color: '#475569' },
  modeTabTextActive: { color: '#ffffff' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2
  },
  authMethodRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    padding: 3,
    marginBottom: 14
  },
  authMethodBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center'
  },
  authMethodBtnActive: { backgroundColor: '#ffffff', elevation: 1 },
  authMethodText: { fontSize: 12, fontWeight: '700', color: '#64748b' },
  authMethodTextActive: { color: '#4338ca' },
  cardTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 13, color: '#64748b', marginTop: 4, marginBottom: 18, lineHeight: 18 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    padding: 10,
    borderRadius: 10,
    marginBottom: 14
  },
  errorText: { flex: 1, color: '#be123c', fontSize: 13, fontWeight: '500' },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    padding: 10,
    borderRadius: 10,
    marginBottom: 14
  },
  noticeText: { flex: 1, color: '#15803d', fontSize: 13, fontWeight: '500' },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 16
  },
  input: { flex: 1, paddingVertical: 12, fontSize: 15, color: '#0f172a' },
  btnRow: { flexDirection: 'row', gap: 10 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#4f46e5',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12
  },
  btnPressed: { opacity: 0.88 },
  btnText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 14,
    borderRadius: 12
  },
  secondaryBtnText: { color: '#334155', fontWeight: '700', fontSize: 14 },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 20,
    paddingVertical: 8
  },
  forgotPasswordBtn: { alignSelf: 'flex-end', marginTop: -8, marginBottom: 14, paddingVertical: 4 },
  forgotPasswordText: { color: '#4f46e5', fontWeight: '700', fontSize: 12 },
  linkText: { color: '#4f46e5', fontWeight: '700', fontSize: 14 }
});
