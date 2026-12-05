import { Tabs } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';

export default function TabsLayout() {
  const { user } = useMobileAuth();
  const isRecruiterOrTpo = user?.role === 'RECRUITER' || user?.role === 'TPO';

  return (
    <Tabs screenOptions={{ headerShown: true, tabBarActiveTintColor: '#4f46e5' }}>
      <Tabs.Screen name="drives" options={{ title: isRecruiterOrTpo ? 'Assigned Drives' : 'Drives' }} />
      <Tabs.Screen name="applications" options={{ title: 'Applications' }} />
      <Tabs.Screen name="sync" options={{ title: 'Sync & Account' }} />
    </Tabs>
  );
}
