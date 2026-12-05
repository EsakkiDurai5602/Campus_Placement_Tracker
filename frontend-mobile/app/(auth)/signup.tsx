import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';

export default function MobileSignupScreen() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('CSE');
  const [cgpa, setCgpa] = useState('8.0');
  const [otpStep, setOtpStep] = useState(false);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSignup = async () => {
    setError(null);
    try {
      await mobileApiRequest('/auth/signup', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          department: department.trim(),
          graduationYear: 2027,
          cgpa: Number(cgpa)
        }
      });
      setOtpStep(true);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Signup failed.');
    }
  };

  const handleConfirm = async () => {
    setError(null);
    try {
      await mobileApiRequest('/auth/confirm-otp', {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), otp: otp.trim() }
      });
      router.replace('/(auth)/login');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Invalid OTP.');
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Student Registration</Text>
      {error && <Text style={styles.error}>{error}</Text>}
      {!otpStep ? (
        <>
          <TextInput style={styles.input} placeholder="Full Name" value={fullName} onChangeText={setFullName} />
          <TextInput style={styles.input} placeholder="Email" autoCapitalize="none" value={email} onChangeText={setEmail} />
          <TextInput style={styles.input} placeholder="Department (CSE)" value={department} onChangeText={setDepartment} />
          <TextInput style={styles.input} placeholder="CGPA" keyboardType="decimal-pad" value={cgpa} onChangeText={setCgpa} />
          <Pressable style={styles.btn} onPress={handleSignup}>
            <Text style={styles.btnText}>Register &amp; Send OTP</Text>
          </Pressable>
        </>
      ) : (
        <>
          <TextInput style={styles.input} placeholder="Email OTP" keyboardType="number-pad" value={otp} onChangeText={setOtp} />
          <Pressable style={styles.btn} onPress={handleConfirm}>
            <Text style={styles.btnText}>Confirm Email</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#f8fafc' },
  heading: { fontSize: 24, fontWeight: '800', color: '#0f172a', marginBottom: 16 },
  error: { color: '#be123c', backgroundColor: '#ffe4e6', padding: 10, borderRadius: 8, marginBottom: 12 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, padding: 12, marginBottom: 12 },
  btn: { backgroundColor: '#4f46e5', padding: 14, borderRadius: 10, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700' }
});
