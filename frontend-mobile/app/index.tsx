import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../src/auth/MobileAuthContext';

export default function IndexGate() {
  const { user, loading } = useMobileAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace('/(auth)/login');
    else router.replace('/(tabs)/drives');
  }, [loading, user, router]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator size="large" color="#4f46e5" />
    </View>
  );
}
