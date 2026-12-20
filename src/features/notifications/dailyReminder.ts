import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// Local "capture your 3 seconds" reminders. Nothing leaves the device: the next seven days are
// scheduled on the phone at a random time between 11:00 and 20:00, re-planned whenever the app
// opens, and skipped for any day the person already shared a clip.

const ENABLED_KEY = 'jello.daily-reminder.enabled.v1';
const SHARED_DAY_KEY = 'jello.daily-reminder.shared-day.v1';
const ID_PREFIX = 'jello-daily-reminder-';
const DAYS_AHEAD = 7;
const WINDOW_START_HOUR = 11;
const WINDOW_END_HOUR = 20;
const MIN_LEAD_MS = 15 * 60_000;

const messages = [
  'What do your 3 seconds look like today?',
  'Quick one: show your people what you’re up to.',
  'Your friends would love 3 seconds of your day.',
  'Catch this moment before it’s gone.',
  'Point, tap, done. 3 seconds is all it takes.',
  'What’s happening right now? Share it.',
  'Today’s moment is waiting for you.',
  'A little moment goes a long way. Share 3 seconds.',
  'Your Rewind is better with today in it.',
  'Look up. That’s your 3 seconds.',
];

const pad = (value: number) => String(value).padStart(2, '0');
const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// Stable per-day randomness, so re-planning on every launch does not move a day's reminder around.
function seeded(key: string, salt: number) {
  let hash = 2166136261 ^ salt;
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 100_000) / 100_000;
}

export async function dailyReminderEnabled() {
  return (await AsyncStorage.getItem(ENABLED_KEY)) !== 'false';
}

async function cancelScheduled(onlyDay?: string) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled
    .filter((item) => item.identifier.startsWith(onlyDay ? `${ID_PREFIX}${onlyDay}` : ID_PREFIX))
    .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)));
}

let planning: Promise<void> | null = null;

/** Re-plans the next seven days. Safe to call often; it only schedules with notification permission. */
export function planDailyReminders(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  planning ??= (async () => {
    try {
      await cancelScheduled();
      if (!await dailyReminderEnabled()) return;
      if ((await Notifications.getPermissionsAsync()).status !== 'granted') return;
      const sharedDay = await AsyncStorage.getItem(SHARED_DAY_KEY);
      const now = new Date();
      for (let offset = 0; offset < DAYS_AHEAD; offset++) {
        const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
        const key = dayKey(day);
        if (key === sharedDay) continue;
        const windowStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), WINDOW_START_HOUR).getTime();
        const windowEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), WINDOW_END_HOUR).getTime();
        const earliest = Math.max(windowStart, now.getTime() + MIN_LEAD_MS);
        if (earliest >= windowEnd) continue;
        const at = earliest + Math.floor(seeded(key, 1) * (windowEnd - earliest));
        const message = messages[Math.floor(seeded(key, 2) * messages.length)]!;
        await Notifications.scheduleNotificationAsync({
          identifier: `${ID_PREFIX}${key}`,
          content: { title: 'jello', body: message, sound: 'default', data: { url: '/(tabs)', kind: 'daily_reminder' } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: 'moments' },
        });
      }
    } catch (error) {
      if (__DEV__) console.warn('[dailyReminder] planning failed', error);
    } finally {
      planning = null;
    }
  })();
  return planning;
}

/** Call after a clip is sent: today's reminder is cancelled and won't be rescheduled. */
export async function markSharedToday() {
  if (Platform.OS === 'web') return;
  const today = dayKey(new Date());
  await AsyncStorage.setItem(SHARED_DAY_KEY, today);
  await cancelScheduled(today).catch(() => undefined);
}

export async function setDailyReminderEnabled(enabled: boolean) {
  await AsyncStorage.setItem(ENABLED_KEY, enabled ? 'true' : 'false');
  await planDailyReminders();
}

/** Sign-out and account deletion: remove everything this device scheduled. */
export async function clearDailyReminders() {
  if (Platform.OS === 'web') return;
  await cancelScheduled().catch(() => undefined);
  await AsyncStorage.removeItem(SHARED_DAY_KEY);
}
