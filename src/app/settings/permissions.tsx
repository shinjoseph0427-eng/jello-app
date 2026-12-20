import { Camera } from 'expo-camera';
import * as Contacts from 'expo-contacts';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GlassCapsule } from '@/components/GlassCapsule';
import { Screen } from '@/components/Screen';
import { SettingsAction } from '@/components/SettingsAction';
import { useAuth } from '@/features/auth/AuthProvider';
import { requestPushPermission } from '@/features/notifications/push';
import { saveNotificationPrompt } from '@/features/notifications/permissionPrompt';
import { useAppPermissions, type PermissionState } from '@/features/permissions/usePermissions';
import { colors, space } from '@/theme/tokens';

type Key = 'camera' | 'notifications' | 'contacts';

// Anything skipped during onboarding can be turned on here. If the OS won't ask again,
// the button opens the Settings app instead; returning refreshes every row.
export default function PermissionsSettingsScreen() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const perms = useAppPermissions();
  const { refresh } = perms;
  const [busy, setBusy] = useState<Key | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const turnOn = async (key: Key) => {
    const state = key === 'camera' ? perms.camera : perms[key];
    if (busy || state === 'granted') return;
    if (state === 'blocked') { void Linking.openSettings(); return; }
    setBusy(key);
    try {
      if (key === 'camera') {
        const cam = await Camera.requestCameraPermissionsAsync();
        if (cam.granted) await Camera.requestMicrophonePermissionsAsync();
      } else if (key === 'notifications') {
        const result = await requestPushPermission();
        if (userId) await saveNotificationPrompt(userId, result === 'unavailable' ? 'skipped' : result);
      } else await Contacts.requestPermissionsAsync();
    } catch { /* the refreshed row shows the outcome */ } finally { refresh(); setBusy(null); }
  };

  const rows: { key: Key; icon: 'camera.fill' | 'bell.fill' | 'person.crop.circle'; tint: string; title: string; note: string; state: PermissionState }[] = [
    { key: 'camera', icon: 'camera.fill', tint: '#0A84FF', title: 'Camera & microphone', note: 'Needed to record your 3 seconds.', state: perms.camera },
    { key: 'notifications', icon: 'bell.fill', tint: '#FF3B30', title: 'Notifications', note: 'Know when a Thread is passed to you or completes.', state: perms.notifications },
    { key: 'contacts', icon: 'person.crop.circle', tint: '#34C759', title: 'Contacts', note: 'Optional. Find friends already on Jello. Never uploaded automatically.', state: perms.contacts },
  ];

  return <Screen>
    <View style={styles.header}>
      <SettingsAction label="Back" icon="chevron.left" onPress={() => router.back()} />
      <Text style={styles.title}>Permissions</Text>
      <View style={styles.spacer} />
    </View>
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <GlassCapsule radius={26} />
        {rows.map((row, index) => <View key={row.key}>
          {index ? <View style={styles.separator} /> : null}
          <View style={styles.row}>
            <View style={[styles.icon, { backgroundColor: row.tint }]}><SymbolView name={row.icon} size={16} tintColor="#FFFFFF" /></View>
            <View style={styles.copy}>
              <Text style={styles.label}>{row.title}</Text>
              <Text style={styles.note}>{row.note}</Text>
            </View>
            {row.state === 'unknown' ? <ActivityIndicator color={colors.text} />
              : row.state === 'granted' ? <Text style={styles.on}>On</Text>
                : <Pressable accessibilityRole="button" accessibilityLabel={`Turn on ${row.title}`} disabled={Boolean(busy)}
                  onPress={() => void turnOn(row.key)} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
                  {busy === row.key ? <ActivityIndicator color="#171717" /> : <Text style={styles.buttonText}>{row.state === 'blocked' ? 'Open Settings' : 'Turn on'}</Text>}
                </Pressable>}
          </View>
        </View>)}
      </View>
      <Text style={styles.footnote}>To turn something off, use Open Settings in your phone’s Settings app › Jello.</Text>
      <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} hitSlop={8} style={styles.link}>
        <Text style={styles.linkText}>Open Settings</Text>
      </Pressable>
    </ScrollView>
  </Screen>;
}

const styles = StyleSheet.create({
  header: { minHeight: 56, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  spacer: { width: 44 },
  content: { padding: space.md, paddingBottom: 60, gap: 14 },
  card: { borderRadius: 26, overflow: 'hidden', paddingHorizontal: 14 },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: '#FFFFFF26', marginLeft: 44 },
  icon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 2 },
  label: { color: colors.text, fontSize: 16, fontWeight: '600' },
  note: { color: colors.secondary, fontSize: 13, lineHeight: 18 },
  on: { color: colors.secondary, fontSize: 15, fontWeight: '600' },
  button: { minHeight: 34, minWidth: 78, borderRadius: 17, backgroundColor: '#FFFFFF', paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#171717', fontSize: 13, fontWeight: '700' },
  pressed: { opacity: 0.75 },
  footnote: { color: colors.secondary, fontSize: 13, lineHeight: 18, paddingHorizontal: 6 },
  link: { alignSelf: 'flex-start', paddingHorizontal: 6, minHeight: 32, justifyContent: 'center' },
  linkText: { color: colors.text, fontSize: 14, fontWeight: '700' },
});
