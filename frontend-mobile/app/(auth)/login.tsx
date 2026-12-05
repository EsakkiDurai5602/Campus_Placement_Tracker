import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';

export default function MobileLoginScreen() {
  const router = useRouter();
  const { signInWithTokens } = useMobileAuth();
  const [email, setEmail] = useState('');
  const [session, setSession] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleStart = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await mobileApiRequest<{ session: string }>('/auth/login/start', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() }
      });
      setSession(res.data.session);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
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

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>PlaceTrack</Text>
      <Text style={styles.sub}>Shared Cognito Email OTP Login (Web &amp; Mobile)</Text>
      {error && <Text style={styles.error}>{error}</Text>}

      {!session ? (
        <>
          <TextInput
            style={styles.input}
            placeholder="Email address"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
          <Pressable style={styles.btn} onPress={handleStart} disabled={busy}>
            <Text style={styles.btnText}>{busy ? 'Sending...' : 'Send Email OTP'}</Text>
          </Pressable>
          <Link href="/(auth)/signup" style={styles.link}>
            New student? Register with Email OTP
          </Link>
        </>
      ) : (
        <>
          <TextInput
            style={styles.input}
            placeholder="Enter 6-8 digit OTP"
            keyboardType="number-pad"
            value={otp}
            onChangeText={setOtp}
          />
          <Pressable style={styles.btn} onPress={handleVerify} disabled={busy}>
            <Text style={styles.btnText}>{busy ? 'Verifying...' : 'Verify & Sign In'}</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#f8fafc' },
  heading: { fontSize: 28, fontWeight: '800', color: '#3730a3' },
  sub: { fontSize: 13, color: '#475569', marginTop: 4, marginBottom: 20 },
  error: { color: '#be123c', backgroundColor: '#ffe4e6', padding: 10, borderRadius: 8, marginBottom: 12 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, padding: 12, marginBottom: 12 },
  btn: { backgroundColor: '#4f46e5', padding: 14, borderRadius: 10, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700' },
  link: { marginTop: 16, textAlign: 'center', color: '#4f46e5', fontWeight: '600' }
});
