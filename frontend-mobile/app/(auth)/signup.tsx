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

export default function MobileSignupScreen() {
  const router = useRouter();
  const { user, loading } = useMobileAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [department, setDepartment] = useState('CSE');
  const [cgpa, setCgpa] = useState('8.0');
  const [otpStep, setOtpStep] = useState(false);
  const [otp, setOtp] = useState('');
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

  const handleSignup = async () => {
    setError(null);
    setBusy(true);
    try {
      await mobileApiRequest('/auth/signup', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          ...(password ? { password } : {}),
          department: department.trim(),
          graduationYear: 2027,
          cgpa: Number(cgpa)
        }
      });
      setOtp('');
      setOtpStep(true);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Signup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    setError(null);
    setBusy(true);
    try {
      await mobileApiRequest('/auth/confirm-otp', {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), otp: otp.trim() }
      });
      router.replace('/(auth)/login');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Invalid OTP.');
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
          <View style={styles.modeTabs}>
            <Pressable
              style={styles.modeTab}
              onPress={() => router.replace('/(auth)/login')}
              accessibilityRole="button"
            >
              <Ionicons name="log-in-outline" size={16} color="#475569" />
              <Text style={styles.modeTabText}>Sign In</Text>
            </Pressable>
            <View style={[styles.modeTab, styles.modeTabActive]}>
              <Ionicons name="person-add-outline" size={16} color="#ffffff" />
              <Text style={[styles.modeTabText, styles.modeTabTextActive]}>Sign Up</Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.headerRow}>
              <View style={styles.badge}>
                <Ionicons name="person-add" size={20} color="#4f46e5" />
              </View>
              <View style={styles.flex}>
                <Text style={styles.heading}>Student Registration</Text>
                <Text style={styles.sub}>Verified via Cognito Email OTP</Text>
              </View>
            </View>

            {error && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color="#be123c" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            {!otpStep ? (
              <>
                <Text style={styles.label}>Full Name</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="person-outline" size={18} color="#64748b" />
                  <TextInput
                    style={styles.input}
                    placeholder="Your full name"
                    placeholderTextColor="#94a3b8"
                    value={fullName}
                    onChangeText={setFullName}
                  />
                </View>

                <Text style={styles.label}>Email</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="mail-outline" size={18} color="#64748b" />
                  <TextInput
                    style={styles.input}
                    placeholder="you@campus.edu"
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={email}
                    onChangeText={setEmail}
                  />
                </View>

                <Text style={styles.label}>Password (8+ chars, uppercase, lowercase, number)</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="lock-closed-outline" size={18} color="#64748b" />
                  <TextInput
                    style={styles.input}
                    placeholder="Set login password"
                    placeholderTextColor="#94a3b8"
                    secureTextEntry
                    autoCapitalize="none"
                    value={password}
                    onChangeText={setPassword}
                  />
                </View>

                <View style={styles.gridRow}>
                  <View style={styles.flex}>
                    <Text style={styles.label}>Department</Text>
                    <View style={styles.inputRow}>
                      <Ionicons name="school-outline" size={18} color="#64748b" />
                      <TextInput
                        style={styles.input}
                        placeholder="CSE"
                        placeholderTextColor="#94a3b8"
                        value={department}
                        onChangeText={setDepartment}
                      />
                    </View>
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.label}>CGPA</Text>
                    <View style={styles.inputRow}>
                      <Ionicons name="ribbon-outline" size={18} color="#64748b" />
                      <TextInput
                        style={styles.input}
                        placeholder="8.0"
                        placeholderTextColor="#94a3b8"
                        keyboardType="decimal-pad"
                        value={cgpa}
                        onChangeText={setCgpa}
                      />
                    </View>
                  </View>
                </View>

                <Pressable
                  style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
                  onPress={handleSignup}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#ffffff" size="small" />
                  ) : (
                    <>
                      <Ionicons name="paper-plane-outline" size={18} color="#ffffff" />
                      <Text style={styles.btnText}>Register &amp; Send OTP</Text>
                    </>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.label}>Email Verification OTP</Text>
                <View style={styles.inputRow}>
                  <Ionicons name="key-outline" size={18} color="#64748b" />
                  <TextInput
                    style={styles.input}
                    placeholder="Enter 6-digit OTP"
                    placeholderTextColor="#94a3b8"
                    keyboardType="number-pad"
                    value={otp}
                    onChangeText={setOtp}
                  />
                </View>
                <Pressable
                  style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
                  onPress={handleConfirm}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#ffffff" size="small" />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle-outline" size={18} color="#ffffff" />
                      <Text style={styles.btnText}>Confirm Email</Text>
                    </>
                  )}
                </Pressable>
              </>
            )}
          </View>

          <Link href="/(auth)/login" asChild>
            <Pressable style={styles.linkBtn}>
              <Ionicons name="log-in-outline" size={16} color="#4f46e5" />
              <Text style={styles.linkText}>Already registered? Sign in</Text>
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
    elevation: 2
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  badge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center'
  },
  heading: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b', marginTop: 2 },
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
  errorText: { flex: 1, color: '#be123c', fontSize: 13 },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  gridRow: { flexDirection: 'row', gap: 10 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 14
  },
  input: { flex: 1, paddingVertical: 11, fontSize: 15, color: '#0f172a' },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#4f46e5',
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 4
  },
  btnPressed: { opacity: 0.88 },
  btnText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 18,
    paddingVertical: 8
  },
  linkText: { color: '#4f46e5', fontWeight: '700', fontSize: 14 }
});
