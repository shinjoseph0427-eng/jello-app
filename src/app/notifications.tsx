import * as Notifications from 'expo-notifications';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { NoNotificationsYet } from '@/components/NoMomentsYet';
import { Screen } from '@/components/Screen';
import {
  dismissNotification,
  listIncomingRequests,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  respondFriendRequest,
  type AppNotification,
} from '@/features/jello/api';
import { colors, radius, space, paperActionText, neutralActionSurface } from '@/theme/tokens';

const iconByType: Record<AppNotification['event_type'], 'person.badge.plus' | 'person.2.fill' | 'camera.fill' | 'rectangle.split.2x1.fill' | 'heart.fill' | 'globe' | 'checkmark.circle.fill' | 'hand.wave.fill' | 'person.3.fill' | 'video.fill' | 'timer' | 'arrowshape.turn.up.left.fill' | 'play.rectangle.fill' | 'link' | 'plus.circle.fill' | 'arrow.turn.up.right'> = {
  nudge: 'hand.wave.fill',
  group_added: 'person.3.fill',
  together_invite: 'video.fill',
  together_contribution: 'video.fill',
  same_moment: 'timer',
  clip_reply: 'arrowshape.turn.up.left.fill',
  rewind_ready: 'play.rectangle.fill',
  chain_invite: 'arrow.turn.up.right',
  chain_turn: 'arrow.turn.up.right',
  chain_accepted: 'person.2.fill',
  chain_grew: 'plus.circle.fill',
  chain_completed: 'checkmark.circle.fill',
  friend_request: 'person.badge.plus',
  friend_accepted: 'person.2.fill',
  moment_received: 'camera.fill',
  moment_completed: 'rectangle.split.2x1.fill',
  reaction: 'heart.fill',
  public_approval_requested: 'globe',
  moment_published: 'checkmark.circle.fill',
};

// Thread events are about the Thread, so its name leads; the body says who did what.
const isThreadEvent = (type: AppNotification['event_type']) => type.startsWith('chain_');
const rowTitle = (item: AppNotification) => isThreadEvent(item.event_type) ? item.title : item.actor_name ?? item.title;
const needsYou = (item: AppNotification) => !item.read_at && (item.event_type === 'chain_turn' || item.event_type === 'chain_invite');

function relativeTime(value: string) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days}d` : new Date(value).toLocaleDateString();
}

export default function NotificationsScreen() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requestIds, setRequestIds] = useState<Set<string>>(new Set());
  const unread = useMemo(() => items.filter((item) => !item.read_at).length, [items]);
  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setRefreshing(true);
    try { const [next, requests] = await Promise.all([listNotifications(), listIncomingRequests()]); setItems(next); setRequestIds(new Set(requests.map((request) => request.request_id))); void Notifications.setBadgeCountAsync(next.filter((item) => !item.read_at).length); }
    catch (error) { if (!quiet) Alert.alert('Could not load notifications', error instanceof Error ? error.message : 'Try again.'); }
    finally { setLoading(false); setRefreshing(false); }
  }, []);

  useFocusEffect(useCallback(() => { void refresh(true); }, [refresh]));
  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener(() => void refresh(true));
    return () => subscription.remove();
  }, [refresh]);

  const open = async (item: AppNotification) => {
    if (!item.read_at) {
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, read_at: new Date().toISOString() } : entry));
      void Notifications.setBadgeCountAsync(Math.max(0, unread - 1));
      await markNotificationRead(item.id).catch(() => refresh(true));
    }
    const url = item.data?.url;
    if (typeof url === 'string' && url.startsWith('/')) router.push(url as never);
  };
  const markAll = async () => {
    const now = new Date().toISOString();
    setItems((current) => current.map((item) => ({ ...item, read_at: item.read_at ?? now })));
    void Notifications.setBadgeCountAsync(0);
    await markAllNotificationsRead().catch(() => refresh(true));
  };
  const remove = async (item: AppNotification) => {
    setItems((current) => current.filter((entry) => entry.id !== item.id));
    await dismissNotification(item.id).catch(() => refresh(true));
  };
  const respond = async (item: AppNotification, accept: boolean) => {
    if (!item.entity_id) return;
    try { await respondFriendRequest(item.entity_id, accept); setRequestIds((current) => { const next = new Set(current); next.delete(item.entity_id!); return next; }); await markNotificationRead(item.id); await refresh(true); }
    catch (error) { Alert.alert('Request not updated', error instanceof Error ? error.message : 'Try again.'); }
  };

  return <Screen>
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.text} onRefresh={() => void refresh()} />}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      ListHeaderComponent={<View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to Friends" onPress={() => router.back()} hitSlop={10} style={styles.backButton}><SymbolView name="chevron.left" tintColor={colors.text} size={18} /></Pressable>
        <View style={styles.headerCopy}>
          <Image source={require('../../assets/images/inbox-wordmark.png')} style={styles.headerWordmark}
            contentFit="contain" accessible accessibilityLabel="Inbox" />
          <Text style={styles.headerDetail}>{unread ? `${unread} unread` : 'All caught up'}</Text>
        </View>
        {unread ? <Pressable onPress={() => void markAll()} hitSlop={12} style={styles.markAllButton}><Text style={styles.markAll}>Read all</Text></Pressable> : <View style={styles.headerActionSpacer} />}
      </View>}
      ListEmptyComponent={loading ? <ActivityIndicator color={colors.text} /> : <NoNotificationsYet />}
      renderItem={({ item }) => <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${rowTitle(item)}. ${item.body}`}
        onPress={() => void open(item)}
        onLongPress={() => Alert.alert(item.title, 'Remove this notification from your inbox?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => void remove(item) }])}
        style={({ pressed }) => [styles.row, !item.read_at && styles.unread, pressed && styles.pressed]}
      >
        <View style={[styles.icon, !item.read_at && styles.iconUnread]}>
          {item.event_type === 'moment_received' || item.event_type === 'moment_completed' ? (
            <Image
              source={item.event_type === 'moment_received'
                ? require('../../assets/images/inbox-camera.png')
                : require('../../assets/images/inbox-moment.png')}
              style={{ width: 28, height: 28 }}
              contentFit="contain"
              tintColor={!item.read_at ? '#19191D' : undefined}
            />
          ) : <SymbolView name={iconByType[item.event_type]} tintColor={!item.read_at ? '#19191D' : colors.secondary} size={20} />}
        </View>
        <View style={styles.copy}><View style={styles.titleLine}><Text numberOfLines={1} style={[styles.title, !item.read_at && styles.titleUnread]}>{rowTitle(item)}</Text><Text style={styles.time}>{relativeTime(item.created_at)}</Text></View><Text numberOfLines={2} style={styles.body}>{item.body}</Text>{needsYou(item) ? <Text style={styles.cta}>Add your moment ›</Text> : null}{item.event_type === 'friend_request' && item.entity_id && requestIds.has(item.entity_id) ? <View style={styles.requestActions}><Pressable onPress={() => void respond(item, false)} hitSlop={8}><Text style={styles.decline}>Decline</Text></Pressable><Pressable onPress={() => void respond(item, true)} style={styles.accept}><Text style={styles.acceptText}>Accept</Text></Pressable></View> : null}</View>
        {!item.read_at ? <View style={styles.dot} /> : null}
      </Pressable>}
    />
  </Screen>;
}

const styles = StyleSheet.create({
  content: { paddingTop: space.lg, paddingBottom: 120, gap: 2 },
  header: { minHeight: 72, marginHorizontal: space.md, marginBottom: space.sm, flexDirection: 'row', alignItems: 'center' },
  backButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1, alignItems: 'center' },
  headerWordmark: { width: 128, height: 52, maxWidth: '100%' },
  headerDetail: { marginTop: 3, color: colors.text, fontSize: 12, fontWeight: '600' },
  markAllButton: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  markAll: { ...paperActionText, color: colors.text, fontSize: 13 },
  headerActionSpacer: { width: 44 },
  row: { marginHorizontal: space.md, minHeight: 82, borderRadius: radius.md, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 12 },
  unread: { backgroundColor: `${colors.text}14` },
  pressed: { opacity: 0.7 },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised },
  iconUnread: { backgroundColor: '#D0D0D0' },
  copy: { flex: 1, gap: 4 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600', flex: 1 },
  titleUnread: { fontWeight: '800' },
  body: { color: colors.text, fontSize: 14, lineHeight: 19 },
  time: { color: colors.text, fontSize: 12 },
  cta: { marginTop: 2, color: colors.text, fontSize: 13, fontWeight: '800' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.text },
  requestActions: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 16 },
  decline: { color: colors.text, fontWeight: '700' },
  accept: { minHeight: 34, borderRadius: 17, ...neutralActionSurface, paddingHorizontal: 15, alignItems: 'center', justifyContent: 'center' },
  acceptText: { ...paperActionText, color: '#FFFFFF' },
});
