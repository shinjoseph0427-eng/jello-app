import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import { Camera } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { colors } from '@/theme/tokens';
import { useAuth } from '@/features/auth/AuthProvider';
import { useAppPermissions, type PermissionState } from '@/features/permissions/usePermissions';
import { refreshPushTokenIfGranted, requestPushPermission } from '@/features/notifications/push';
import { saveNotificationPrompt } from '@/features/notifications/permissionPrompt';

// Onboarding asks for everything Jello needs, once, in one place: camera + mic to record
// your 3 seconds, notifications to hear when a Thread is waiting. Each is optional here and
// can be turned on later from Settings › Permissions. Contacts stay opt-in on Find friends.
export default function PermissionsOnboardingScreen() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const { camera, notifications, refresh } = useAppPermissions();
  const [busy, setBusy] = useState<'camera' | 'notifications' | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const allowCamera = async () => {
    if (busy) return;
    if (camera === 'blocked') { void Linking.openSettings(); return; }
    setBusy('camera');
    try {
      const cam = await Camera.requestCameraPermissionsAsync();
      if (cam.granted) await Camera.requestMicrophonePermissionsAsync();
      void Haptics.selectionAsync().catch(() => undefined);
    } catch { /* state below shows what happened */ } finally { refresh(); setBusy(null); }
  };

  const allowNotifications = async () => {
    if (busy || !userId) return;
    if (notifications === 'blocked') { void Linking.openSettings(); return; }
    setBusy('notifications');
    try {
      const result = await requestPushPermission();
      await saveNotificationPrompt(userId, result === 'unavailable' ? 'skipped' : result);
      if (result === 'granted') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } finally { refresh(); setBusy(null); }
  };

  const next = () => {
    if (busy) return;
    if (userId && notifications !== 'granted') void saveNotificationPrompt(userId, notifications === 'blocked' ? 'denied' : 'skipped');
    if (notifications === 'granted') void refreshPushTokenIfGranted().catch(() => undefined);
    router.replace('/onboarding/connect');
  };

  const allSet = camera === 'granted' && notifications === 'granted';
  const loading = camera === 'unknown' || notifications === 'unknown';

  return (
    <Screen style={styles.root}>
      <Stack.Screen options={{ gestureEnabled: false, animation: 'fade' }} />
      {loading ? <View style={styles.center}><ActivityIndicator color={colors.text} /></View> : <>
        <View style={styles.center}>
          <Text accessibilityRole="header" style={styles.title}>Two quick things</Text>
          <Text style={styles.copy}>So you can add your 3 seconds, and know when a Thread is waiting for you.</Text>
          <View style={styles.list}>
            <PermissionRow icon="camera.fill" title="Camera & microphone" note="Record your moment. Nothing is shared until you send it."
              state={camera} busy={busy === 'camera'} onPress={() => void allowCamera()} />
            <PermissionRow icon="bell.badge.fill" title="Notifications" note="When you’re passed a Thread, a spot is about to fill, or it’s complete."
              state={notifications} busy={busy === 'notifications'} onPress={() => void allowNotifications()} />
          </View>
        </View>
        <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={next}
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
          <GlassCapsule interactive tintColor={INK_GLASS} />
          <Text style={styles.primaryText}>{allSet ? 'Continue' : 'Continue for now'}</Text>
        </Pressable>
        <Text style={styles.footnote}>{allSet ? 'You’re all set.' : 'You can turn these on anytime in Settings › Permissions.'}</Text>
      </>}
    </Screen>
  );
}

function PermissionRow({ icon, title, note, state, busy, onPress }: {
  icon: 'camera.fill' | 'bell.badge.fill'; title: string; note: string; state: PermissionState; busy: boolean; onPress: () => void;
}) {
  return <View style={styles.row}>
    <GlassCapsule radius={22} />
    <View style={styles.rowIcon}><SymbolView name={icon} size={22} tintColor={colors.text} /></View>
    <View style={styles.rowCopy}>
      <Text style={styles.rowTitle}>{title}</Text>
      <Text style={styles.rowNote}>{note}</Text>
    </View>
    {state === 'granted' ? <SymbolView name="checkmark.circle.fill" size={26} tintColor="#30D158" accessibilityLabel={`${title} on`} />
      : <Pressable accessibilityRole="button" accessibilityLabel={`Allow ${title}`} onPress={onPress} disabled={busy} hitSlop={6}
        style={({ pressed }) => [styles.allow, pressed && styles.pressed]}>
        {busy ? <ActivityIndicator color="#171717" /> : <Text style={styles.allowText}>{state === 'blocked' ? 'Settings' : 'Allow'}</Text>}
      </Pressable>}
  </View>;
}

const styles = StyleSheet.create({
  root: {},
  center: { flex: 1, paddingHorizontal: 24, justifyContent: 'center', gap: 12 },
  title: { color: colors.text, fontSize: 32, fontWeight: '800', letterSpacing: -0.8 },
  copy: { color: colors.text, opacity: 0.8, fontSize: 16, lineHeight: 22, maxWidth: 340 },
  list: { marginTop: 18, gap: 12 },
  row: { minHeight: 84, borderRadius: 22, overflow: 'hidden', padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center' },
  rowCopy: { flex: 1, gap: 3 },
  rowTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  rowNote: { color: colors.secondary, fontSize: 13, lineHeight: 18 },
  allow: { minWidth: 76, height: 36, borderRadius: 18, backgroundColor: '#FFFFFF', paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  allowText: { color: '#171717', fontSize: 14, fontWeight: '700' },
  primary: { marginHorizontal: 24, minHeight: 56, borderRadius: 28, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
  primaryText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  footnote: { color: colors.secondary, fontSize: 13, textAlign: 'center', marginTop: 12, marginBottom: 8 },
});
