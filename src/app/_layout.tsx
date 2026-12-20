import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router, Stack, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { Image } from 'expo-image';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { PhotoDeliveryBanner } from '@/components/PhotoDeliveryBanner';
import { momentsQuery } from '@/features/jello/momentsQuery';
import { getPhotoDeliveryVersion, resumePhotoOutbox, subscribePhotoOutbox } from '@/features/jello/photoOutbox';
import { getClipDeliveryVersion, resumeClipOutbox, subscribeClipOutbox } from '@/features/clips/outbox';
import { refreshPushTokenIfGranted, subscribeToPushTokenChanges } from '@/features/notifications/push';
import { clearDailyReminders, planDailyReminders } from '@/features/notifications/dailyReminder';

function AppServices() {
  const { session, loading } = useAuth();
  const userId = session?.user.id;
  const queryClient = useQueryClient();
  useEffect(() => {
    if (loading) return;
    if (!userId) {
      void clearDailyReminders();
      return;
    }
    void planDailyReminders();
  }, [loading, userId]);
  useEffect(() => {
    if (!userId) return;
    const options = momentsQuery(userId);
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: options.queryKey }, { cancelRefetch: false });
      for (const key of ['notifications', 'notification-count', 'incoming-requests', 'friends', 'groups', 'group-posts', 'group-days', 'together', 'chains', 'chain']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    };
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        resumePhotoOutbox();
        resumeClipOutbox();
        void planDailyReminders();
        void refreshPushTokenIfGranted().catch(() => undefined);
        void queryClient.fetchQuery(options).catch(() => undefined);
      }
    });
    const notification = Notifications.addNotificationReceivedListener(invalidate);
    const unsubscribePushTokens = subscribeToPushTokenChanges();
    let deliveryVersion = getPhotoDeliveryVersion();
    const unsubscribe = subscribePhotoOutbox(() => {
      const next = getPhotoDeliveryVersion();
      if (next !== deliveryVersion) {
        deliveryVersion = next;
        invalidate();
      }
    });
    let clipVersion = getClipDeliveryVersion();
    const unsubscribeClips = subscribeClipOutbox(() => {
      const next = getClipDeliveryVersion();
      if (next !== clipVersion) {
        clipVersion = next;
        void queryClient.invalidateQueries({ queryKey: ['together'] });
        for (const key of ['groups', 'group-posts', 'group-days']) void queryClient.invalidateQueries({ queryKey: [key] });
      }
    });
    return () => { appState.remove(); notification.remove(); unsubscribePushTokens(); unsubscribe(); unsubscribeClips(); };
  }, [queryClient, userId]);
  return null;
}

export default function RootLayout() {
  const segments = useSegments();
  const paperChrome = segments[0] === 'onboarding' && (segments[1] === 'notifications' || segments[1] === 'invite');
  const reduceMotion = useReducedMotion();
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } }));
  useEffect(() => {
    if (Platform.OS === 'ios') Image.configureCache({ maxDiskSize: 120 * 1024 * 1024, maxMemoryCost: 48 * 1024 * 1024 });
  }, []);
  useEffect(() => {
    const openNotification = (response: Notifications.NotificationResponse | null) => {
      const url = response?.notification.request.content.data?.url;
      if (typeof url === 'string' && url.startsWith('/')) router.push(url as never);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(openNotification);
    void Notifications.getLastNotificationResponseAsync().then(openNotification).catch(() => undefined);
    return () => subscription.remove();
  }, []);
  return <GestureHandlerRootView style={{ flex: 1 }}><QueryClientProvider client={queryClient}><AuthProvider><AppServices /><StatusBar style={paperChrome ? 'dark' : 'light'} /><Stack screenOptions={{
    headerShown: false,
    animation: reduceMotion ? 'none' : 'slide_from_right',
    contentStyle: { backgroundColor: '#4F5149' },
  }} /><PhotoDeliveryBanner /></AuthProvider></QueryClientProvider></GestureHandlerRootView>;
}
