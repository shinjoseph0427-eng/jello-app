import AsyncStorage from '@react-native-async-storage/async-storage';

// Remembers how this user answered the in-app notification pre-prompt (onboarding step).
// "skipped" users get exactly one more pre-prompt after their first jello; "denied" users are never re-asked.
export type NotificationPromptResult = 'granted' | 'denied' | 'skipped';
type PromptRecord = { result: NotificationPromptResult; reasked?: boolean; at: string };

const key = (userId: string) => `jello.notification-prompt.${userId}`;

export async function getNotificationPrompt(userId: string): Promise<PromptRecord | null> {
  const stored = await AsyncStorage.getItem(key(userId)).catch(() => null);
  if (!stored) return null;
  try {
    return JSON.parse(stored) as PromptRecord;
  } catch {
    return null;
  }
}

export async function saveNotificationPrompt(userId: string, result: NotificationPromptResult, reasked = false) {
  const previous = await getNotificationPrompt(userId);
  const record: PromptRecord = { result, reasked: reasked || previous?.reasked === true, at: new Date().toISOString() };
  await AsyncStorage.setItem(key(userId), JSON.stringify(record)).catch(() => undefined);
}

/** True once: the user skipped the onboarding pre-prompt and hasn't been re-asked yet. */
export async function shouldReaskNotifications(userId: string) {
  const record = await getNotificationPrompt(userId);
  return record?.result === 'skipped' && !record.reasked;
}
