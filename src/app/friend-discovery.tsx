import { Redirect, Stack } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { FriendsScreen } from './(tabs)/friends';
import { useAuth } from '@/features/auth/AuthProvider';

export default function FriendDiscovery() {
  const reduceMotion = useReducedMotion();
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <Redirect href="/auth/welcome" />;
  return <>
    <Stack.Screen options={{
      presentation: 'formSheet',
      animation: reduceMotion ? 'none' : 'slide_from_bottom',
      sheetAllowedDetents: [0.94, 1],
      sheetGrabberVisible: true,
      sheetCornerRadius: 32,
      contentStyle: { backgroundColor: '#FAF9F6' },
    }} />
    <FriendsScreen discovery />
  </>;
}
