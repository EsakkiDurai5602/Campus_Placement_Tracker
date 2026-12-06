import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';

export default function TabsLayout() {
  const { user } = useMobileAuth();
  const isTpo = user?.role === 'TPO';
  const isRecruiterOrTpo = user?.role === 'RECRUITER' || isTpo;

  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        headerStyle: {
          backgroundColor: '#ffffff'
        },
        headerTitleStyle: {
          fontWeight: '700',
          fontSize: 18,
          color: '#0f172a'
        },
        headerShadowVisible: true,
        tabBarActiveTintColor: '#4f46e5',
        tabBarInactiveTintColor: '#64748b',
        tabBarStyle: {
          backgroundColor: '#ffffff',
          borderTopColor: '#e2e8f0',
          height: 62,
          paddingBottom: 8,
          paddingTop: 6
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600'
        }
      }}
    >
      <Tabs.Screen
        name="drives"
        options={{
          title: isRecruiterOrTpo ? 'Assigned Drives' : 'Placement Drives',
          tabBarLabel: 'Drives',
          tabBarIcon: ({ size, focused }) => (
            <Ionicons
              name={focused ? 'briefcase' : 'briefcase-outline'}
              size={size}
              color={focused ? '#4f46e5' : '#64748b'}
            />
          )
        }}
      />
      <Tabs.Screen
        name="applications"
        options={{
          title: 'My Applications',
          tabBarLabel: 'Applications',
          tabBarIcon: ({ size, focused }) => (
            <Ionicons
              name={focused ? 'document-text' : 'document-text-outline'}
              size={size}
              color={focused ? '#4f46e5' : '#64748b'}
            />
          )
        }}
      />
      <Tabs.Screen
        name="admin"
        options={{
          title: 'Admin Console',
          tabBarLabel: 'Admin',
          href: isTpo ? undefined : null,
          tabBarIcon: ({ size, focused }) => (
            <Ionicons
              name={focused ? 'shield-checkmark' : 'shield-checkmark-outline'}
              size={size}
              color={focused ? '#4f46e5' : '#64748b'}
            />
          )
        }}
      />
      <Tabs.Screen
        name="sync"
        options={{
          title: 'Profile & Sync',
          tabBarLabel: 'Account',
          tabBarIcon: ({ size, focused }) => (
            <Ionicons
              name={focused ? 'person-circle' : 'person-circle-outline'}
              size={size}
              color={focused ? '#4f46e5' : '#64748b'}
            />
          )
        }}
      />
    </Tabs>
  );
}
