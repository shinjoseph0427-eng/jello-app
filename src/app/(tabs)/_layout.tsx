import { Redirect } from 'expo-router';
import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAuth } from '@/features/auth/AuthProvider';

// The system tab bar (UITabBarController): iOS 26 Liquid Glass, drag across it to switch tabs,
// it shrinks while scrolling, and it follows accessibility settings automatically.
// "New group", Friends and Settings, which used to sit in a "+" menu here, stay reachable:
// the Threads header (+, profile circle) and the camera's Friends pill.
export default function TabLayout() {
  const { session, loading, profile, profileLoading } = useAuth();

  if (loading || profileLoading) return <View style={styles.loading}><ActivityIndicator color="#FFFFFF" /></View>;
  if (!session) return <Redirect href="/auth/welcome" />;
  if (!profile?.username_completed) return <Redirect href="/onboarding/profile" />;

  return (
    <NativeTabs tintColor="#FFFFFF" minimizeBehavior="onScrollDown">
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>camera</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'camera', selected: 'camera.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="moments">
        <NativeTabs.Trigger.Label>thread</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'square.stack', selected: 'square.stack.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="notifications">
        <NativeTabs.Trigger.Label>inbox</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'bell', selected: 'bell.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="friends" hidden />
      <NativeTabs.Trigger name="more" hidden />
    </NativeTabs>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#4F5149' },
});
