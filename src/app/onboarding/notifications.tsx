import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { AmbientBackground } from '@/components/AmbientBackground';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import { useAuth } from '@/features/auth/AuthProvider';
import { refreshPushTokenIfGranted, requestPushPermission } from '@/features/notifications/push';
import { saveNotificationPrompt } from '@/features/notifications/permissionPrompt';

// Pre-permission step. Only "Turn on notifications" triggers the OS prompt.
// Onboarding: shown immediately after profile setup, before connecting with friends.
// ?reask=1: the single follow-up after a user who skipped sends their first jello.
export default function NotificationOnboardingScreen() {
  const { reask } = useLocalSearchParams<{ reask?: string }>();
  const isReask = reask === '1';
  const { session } = useAuth();
  const userId = session?.user.id;
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);

  const done = async () => {
    if (isReask) {
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)');
      return;
    }
    router.replace('/onboarding/connect');
  };

  // Skip the screen when the OS already has an answer: never nag after an OS-level "no".
  useEffect(() => {
    let cancelled = false;
    void Notifications.getPermissionsAsync()
      .then(async (current) => {
        if (cancelled || !userId) return;
        if (current.status === 'granted') {
          await saveNotificationPrompt(userId, 'granted', isReask);
          void refreshPushTokenIfGranted().catch(() => undefined);
          await done();
        } else if (current.status === 'denied' && !current.canAskAgain) {
          await saveNotificationPrompt(userId, 'denied', isReask);
          await done();
        } else setChecking(false);
      })
      .catch(() => { if (!cancelled) setChecking(false); });
    return () => { cancelled = true; };
    // Runs once per mount; `done` only navigates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const turnOn = async () => {
    if (busy || !userId) return;
    setBusy(true);
    try {
      const result = await requestPushPermission();
      await saveNotificationPrompt(userId, result === 'unavailable' ? 'skipped' : result, isReask);
      if (result === 'granted') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await done();
    } finally {
      setBusy(false);
    }
  };

  const notNow = async () => {
    if (busy || !userId) return;
    void Haptics.selectionAsync().catch(() => undefined);
    await saveNotificationPrompt(userId, 'skipped', isReask);
    await done();
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <AmbientBackground />
      <Stack.Screen options={{ gestureEnabled: isReask, animation: isReask ? 'slide_from_bottom' : 'fade' }} />
      {checking ? <View style={styles.center}><ActivityIndicator color="#171717" /></View> : <>
        <View style={styles.center}>
          <View style={styles.badge}>
            <SymbolView name="bell.badge.fill" size={44} tintColor="#171717"
              fallback={<Image source={require('../../../assets/images/doodles/paper-plane.png')}
                tintColor="#171717" style={styles.fallbackIcon} contentFit="contain" />} />
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            {isReask ? 'nice, first jello sent 👀' : 'Don’t miss a jello 👀'}
          </Text>
          <Text style={styles.copy}>
            {isReask
              ? 'Turn on notifications to know when friends add their clips, plus one daily nudge.'
              : 'Know when friends send you a jello, plus one daily nudge to send yours.'}
          </Text>
        </View>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void turnOn()}
          style={({ pressed }) => [styles.primary, (pressed || busy) && styles.pressed]}>
          <GlassCapsule interactive tintColor={INK_GLASS} />
          {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Turn on notifications</Text>}
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void notNow()} hitSlop={8} style={styles.secondary}>
          <Text style={styles.secondaryText}>Not now</Text>
        </Pressable>
      </>}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FAF9F6', paddingHorizontal: 24 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  badge: { width: 96, height: 96, borderRadius: 34, backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth, borderColor: '#DDD9D2', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  fallbackIcon: { width: 44, height: 44 },
  title: { color: '#171717', fontSize: 30, fontWeight: '700', letterSpacing: -0.8, textAlign: 'center' },
  copy: { color: '#6F6C67', fontSize: 16, lineHeight: 22, textAlign: 'center', maxWidth: 320 },
  primary: { minHeight: 56, borderRadius: 28, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
  primaryText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  secondary: { minHeight: 50, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  secondaryText: { color: '#6F6C67', fontSize: 16, fontWeight: '600' },
});
