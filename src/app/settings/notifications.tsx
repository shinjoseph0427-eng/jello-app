import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, AppState, Linking, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { SettingsAction } from '@/components/SettingsAction';
import { NativeNotificationForm, nativeNotificationFormAvailable } from '@/components/NativeNotificationForm';
import { getNotificationPreferences, setNotificationPreference, type NotificationCategory } from '@/features/clips/api';
import { enablePushNotifications, pushPermissionStatus } from '@/features/notifications/push';
import { dailyReminderEnabled, setDailyReminderEnabled } from '@/features/notifications/dailyReminder';
import { setAutoplayEnabled, useAutoplaySetting } from '@/features/playback/autoplay';
import { colors, space } from '@/theme/tokens';

const categories: { value: NotificationCategory; label: string; note: string }[] = [
  { value: 'together', label: 'Together', note: 'When a friend starts a moment with you or adds their clip' },
  { value: 'same_moment', label: 'Same Moment', note: 'When friends ask everyone to capture in the next 5 minutes' },
  { value: 'replies', label: 'Replies', note: 'When someone replies to your clip' },
  { value: 'reactions', label: 'Reactions', note: 'When someone reacts to your moment' },
  { value: 'groups', label: 'Groups', note: 'When you’re added to a group' },
  { value: 'rewind', label: 'Rewind', note: 'When your weekly Rewind is ready' },
  { value: 'friends', label: 'Friend requests', note: 'New requests and accepted invites' },
  { value: 'nudges', label: 'Nudges', note: 'Gentle reminders from friends' },
];

export default function NotificationSettingsScreen() {
  const [status, setStatus] = useState<string>();
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const [reminder, setReminder] = useState<boolean>();
  useEffect(() => { void dailyReminderEnabled().then(setReminder); }, []);
  const autoplay = useAutoplaySetting();
  const toggleReminder = (value: boolean) => {
    setReminder(value);
    void setDailyReminderEnabled(value);
  };
  const preferences = useQuery({ queryKey: ['notification-preferences'], queryFn: getNotificationPreferences, staleTime: 60_000 });
  useEffect(() => {
    const refresh = () => void pushPermissionStatus().then(setStatus).catch(() => setStatus('undetermined'));
    refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, []);

  const changePermission = async () => {
    setBusy(true);
    try {
      if (status === 'denied' || status === 'granted') await Linking.openSettings();
      else await enablePushNotifications();
    } catch (error) {
      Alert.alert('Could not change notifications', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setStatus(await pushPermissionStatus().catch(() => status));
      setBusy(false);
    }
  };

  const enabled = (category: NotificationCategory) =>
    preferences.data?.find((item) => item.category === category)?.enabled ?? true;
  const toggle = (category: NotificationCategory, value: boolean) => {
    queryClient.setQueryData(['notification-preferences'], (old: { category: NotificationCategory; enabled: boolean }[] | undefined) =>
      [...(old ?? []).filter((item) => item.category !== category), { category, enabled: value }]);
    void setNotificationPreference(category, value)
      .catch(() => Alert.alert('Not saved', 'Check your connection and try again.'))
      .finally(() => void queryClient.invalidateQueries({ queryKey: ['notification-preferences'] }));
  };

  const nativeCategories = categories.map((category) => ({ ...category, enabled: enabled(category.value) }));

  return <Screen>
    <View style={styles.header}>
      <SettingsAction label="Back" icon="chevron.left" onPress={() => router.back()} />
      <Text style={styles.title}>Notifications</Text>
      <View style={styles.spacer} />
    </View>
    {nativeNotificationFormAvailable ? <NativeNotificationForm
      status={status}
      busy={busy}
      reminder={reminder}
      autoplay={autoplay}
      categories={nativeCategories}
      preferencesReady={Boolean(preferences.data)}
      preferencesError={preferences.isError}
      onPermission={() => void changePermission()}
      onOpenSettings={() => void Linking.openSettings()}
      onReminder={toggleReminder}
      onAutoplay={setAutoplayEnabled}
      onCategory={toggle}
    /> : <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.row}>
        <Text style={styles.label}>Push notifications</Text>
        <Switch accessibilityLabel="Push notifications" disabled={!status || busy}
          value={status === 'granted'} onValueChange={() => void changePermission()} />
      </View>
      {status === 'denied' && <Text style={styles.note}>Notifications are off for Jello. You can turn them back on in your phone’s Settings.</Text>}
      {(status === 'denied' || status === 'granted') &&
        <SettingsAction label={status === 'denied' ? 'Turn on in Settings' : 'Open Settings'} disabled={busy} onPress={() => void Linking.openSettings()} />}
      <Text style={styles.section}>Reminders</Text>
      <View style={styles.row}>
        <View style={styles.copy}>
          <Text style={styles.label}>Daily reminder</Text>
          <Text style={styles.rowNote}>
            {status === 'granted' ? 'One nudge a day, sometime between 11 am and 8 pm. Skipped once you’ve shared.' : 'Turn on push notifications to get a daily reminder.'}
          </Text>
        </View>
        <Switch accessibilityLabel="Daily reminder" disabled={reminder === undefined || status !== 'granted'}
          value={Boolean(reminder) && status === 'granted'} onValueChange={toggleReminder} />
      </View>
      <Text style={styles.section}>Playback</Text>
      <View style={styles.row}>
        <View style={styles.copy}>
          <Text style={styles.label}>Autoplay in Threads</Text>
          <Text style={styles.rowNote}>Visible moments play silently. Off: tap a moment to play it.</Text>
        </View>
        <Switch accessibilityLabel="Autoplay in Threads" value={autoplay} onValueChange={setAutoplayEnabled} />
      </View>
      <Text style={styles.section}>Notify me about</Text>
      {preferences.isError ? <Text style={styles.note}>Couldn’t load your choices. Pull back and try again.</Text> : categories.map((category) => (
        <View key={category.value} style={styles.row}>
          <View style={styles.copy}>
            <Text style={styles.label}>{category.label}</Text>
            <Text style={styles.rowNote}>{category.note}</Text>
          </View>
          <Switch accessibilityLabel={category.label} disabled={!preferences.data}
            value={enabled(category.value)} onValueChange={(value) => toggle(category.value, value)} />
        </View>
      ))}
      <Text style={styles.note}>Turning a type off stops its push alerts. You’ll still see it in your inbox.</Text>
    </ScrollView>}
  </Screen>;
}

const styles = StyleSheet.create({
  header: { minHeight: 56, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  spacer: { width: 44 },
  content: { padding: space.lg, gap: 12, paddingBottom: 60 },
  row: { minHeight: 56, gap: 12, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, paddingVertical: 6 },
  copy: { flex: 1, gap: 2 },
  label: { flex: 1, color: colors.text, fontSize: 17 },
  rowNote: { color: colors.secondary, fontSize: 13, lineHeight: 18 },
  section: { color: colors.secondary, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 14 },
  note: { color: colors.secondary, fontSize: 14, lineHeight: 20 },
});
