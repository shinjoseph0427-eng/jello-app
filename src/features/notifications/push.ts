import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { planDailyReminders } from './dailyReminder';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { registerPushToken, wakeNotificationWorker } from '@/features/jello/api';

const DEVICE_ID_KEY = 'jello.push-device-id';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: true, shouldShowBanner: true, shouldShowList: true }),
});

async function deviceId() {
  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  if (existing) return existing;
  const next = `${Platform.OS}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  await SecureStore.setItemAsync(DEVICE_ID_KEY, next);
  return next;
}

export async function pushPermissionStatus() {
  return (await Notifications.getPermissionsAsync()).status;
}

// Android 13+ only shows the POST_NOTIFICATIONS prompt once a channel exists.
// "moments" matches the expo-notifications plugin's defaultChannel in app.json.
async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('moments', {
    name: 'Jello activity',
    description: 'Friend requests, new Jellos, replies, groups, and Rewind updates',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 250, 150, 250],
    enableVibrate: true,
    showBadge: true,
  });
}

export async function enablePushNotifications() {
  if (!Device.isDevice) throw new Error('Push notifications require a physical device.');
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  const permission = current.status === 'granted' ? current : await Notifications.requestPermissionsAsync();
  if (permission.status !== 'granted') throw new Error('Notifications are not allowed.');
  void planDailyReminders();
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) throw new Error('EAS project ID is missing.');
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await registerPushToken(token, await deviceId(), Platform.OS as 'ios' | 'android', Constants.expoConfig?.version);
  wakeNotificationWorker();
  return token;
}

export async function refreshPushTokenIfGranted() {
  if (!Device.isDevice) return;
  if ((await Notifications.getPermissionsAsync()).status !== 'granted') return;
  await enablePushNotifications();
}

/** Keeps the backend token current when Expo rotates it while the app is running. */
export function subscribeToPushTokenChanges() {
  if (!Device.isDevice) return () => undefined;
  const subscription = Notifications.addPushTokenListener((next) => {
    void deviceId()
      .then((id) => registerPushToken(
        next.data,
        id,
        Platform.OS as 'ios' | 'android',
        Constants.expoConfig?.version,
      ))
      .then(wakeNotificationWorker)
      .catch(() => undefined);
  });
  return () => subscription.remove();
}

export type PushPermissionResult = 'granted' | 'denied' | 'unavailable';

/** Shows the OS prompt (if still askable), registers the token on grant, and never throws. */
export async function requestPushPermission(): Promise<PushPermissionResult> {
  if (!Device.isDevice) return 'unavailable';
  try {
    await enablePushNotifications();
    return 'granted';
  } catch {
    const status = await pushPermissionStatus().catch(() => 'undetermined');
    // Granted but token registration failed (offline etc.): AuthProvider retries on next launch.
    return status === 'granted' ? 'granted' : 'denied';
  }
}
