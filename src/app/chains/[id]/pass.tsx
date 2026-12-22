import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthProvider';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { FriendAvatarCircle } from '@/components/FriendAvatarCircle';
import { Body, EditorialTitle, Eyebrow, PrimaryButton, ScreenHeader } from '@/components/thread/ui';
import { chainInviteUrl, createChainInvite, getChain, passChainMany } from '@/features/chains/api';
import { chainFull, invitesAvailable, peopleInChain, spotsLeft, useChainView } from '@/features/chains/rules';
import { waitForChainDelivery } from '@/features/clips/outbox';
import { listFriends } from '@/features/jello/api';
import { track } from '@/lib/analytics';
import { colors, space, type } from '@/theme/tokens';

/** Pass the Thread to several friends at once. First come, first served. */
export default function PassThreadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const me = session?.user.id;
  const chain = useQuery({ queryKey: ['chain', id], queryFn: () => getChain(id), enabled: Boolean(id) });
  const friends = useQuery({ queryKey: ['friends', 'chain-pass'], queryFn: listFriends });
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<'pass' | 'link' | null>(null);
  const data = useChainView(chain.data, id);
  const inThread = data ? peopleInChain(data) : new Set<string>();
  const candidates = (friends.data ?? []).filter((friend) => !inThread.has(friend.id));
  const full = data ? chainFull(data) : false;
  const left = data ? spotsLeft(data) : 0;
  const cap = data ? invitesAvailable(data, me) : 0;
  const relay = data?.start_mode === 'self';

  const toggle = (friendId: string) => {
    setPicked((current) => {
      if (current.includes(friendId)) return current.filter((value) => value !== friendId);
      if (current.length >= cap) {
        Alert.alert('That’s enough for now', relay
          ? 'Pass it to 2 friends at a time. If one doesn’t join in 24 hours, you can pass again.'
          : `With ${left === 1 ? '1 spot' : `${left} spots`} left, you can pass to ${cap} ${cap === 1 ? 'person' : 'people'}.`);
        return current;
      }
      return [...current, friendId];
    });
    void Haptics.selectionAsync().catch(() => undefined);
  };
  const pass = async () => {
    if (busy || !picked.length) return;
    setBusy('pass');
    try {
      // If your moment is still uploading, let it land first: only people in the Thread can pass.
      await waitForChainDelivery(id);
      await passChainMany(id, picked);
      track('chain_passed');
      track('thread_passed');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['chain', id] });
      void queryClient.invalidateQueries({ queryKey: ['chains'] });
      router.back();
    } catch (error) {
      Alert.alert('Thread not passed', error instanceof Error ? error.message : 'Try again.');
      void queryClient.invalidateQueries({ queryKey: ['chain', id] });
    } finally {
      setBusy(null);
    }
  };
  const link = async () => {
    if (busy || !data) return;
    setBusy('link');
    try {
      const token = await createChainInvite(id);
      track('chain_invitation_sent');
      await Share.share({ message: `Add 3 seconds of your life to “${data.title}”: ${chainInviteUrl(token)}` });
    } catch (error) {
      Alert.alert('Invite not created', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AmbientBackground />
      <ScreenHeader icon="xmark" onBack={() => router.back()} />
      {!data ? <View style={styles.center}><ActivityIndicator color={colors.text} /></View> : (
        <>
          <FlatList
            data={full || cap === 0 ? [] : candidates}
            keyExtractor={(friend) => friend.id}
            contentContainerStyle={styles.content}
            ListHeaderComponent={(
              <View style={styles.header}>
                <Eyebrow>{full ? 'This Thread is full' : `${left === 1 ? '1 spot' : `${left} spots`} left · first come, first served`}</Eyebrow>
                <EditorialTitle size="title">Pass the Thread</EditorialTitle>
                <Body muted>{full ? 'Every spot is taken.' : cap === 0
                  ? 'Your friends have it. If one doesn’t join in 24 hours, you can pass again.'
                  : relay ? `Pick ${cap === 1 ? '1 friend' : 'up to 2 friends'}. Whoever adds first gets the next spot, then passes it on.`
                  : `Pick up to ${cap}. Whoever adds first gets the spot.`}</Body>
              </View>
            )}
            ListEmptyComponent={full || cap === 0 ? null : friends.isLoading ? <ActivityIndicator color={colors.text} />
              : (friends.data ?? []).length === 0 ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Find friends" disabled={Boolean(busy)}
                  onPress={() => router.push('/friend-discovery')} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <View style={styles.linkIcon}><SymbolView name="person.badge.plus" tintColor="#171717" size={16} /></View>
                  <View style={styles.copy}>
                    <Text style={styles.name}>Find friends</Text>
                    <Text style={styles.handle}>No friends on Jello yet</Text>
                  </View>
                  <SymbolView name="chevron.right" tintColor={colors.text} size={14} />
                </Pressable>
              )
              : <Body muted>Everyone you know is already in this Thread. Send a link to someone new.</Body>}
            renderItem={({ item }) => {
              const checked = picked.includes(item.id);
              return (
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={item.display_name}
                  disabled={Boolean(busy)} onPress={() => toggle(item.id)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <FriendAvatarCircle name={item.display_name} avatarPath={item.avatar_path} personId={item.id} size={40} />
                  <View style={styles.copy}>
                    <Text numberOfLines={1} style={styles.name}>{item.display_name}</Text>
                    <Text numberOfLines={1} style={styles.handle}>@{item.username}</Text>
                  </View>
                  <View style={[styles.check, checked && styles.checkOn]}>
                    {checked && <SymbolView name="checkmark" tintColor="#171717" size={13} weight="bold" />}
                  </View>
                </Pressable>
              );
            }}
            ListFooterComponent={full ? null : (
              <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={() => void link()} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                <View style={styles.linkIcon}><SymbolView name="link" tintColor="#171717" size={16} /></View>
                <View style={styles.copy}>
                  <Text style={styles.name}>Someone new</Text>
                  <Text style={styles.handle}>Private link · 7 days</Text>
                </View>
                {busy === 'link' ? <ActivityIndicator color={colors.text} /> : <SymbolView name="square.and.arrow.up" tintColor={colors.text} size={16} />}
              </Pressable>
            )}
          />
          {picked.length > 0 && (
            <View style={styles.footer}>
              <PrimaryButton label={picked.length === 1 ? 'Pass to 1 friend' : `Pass to ${picked.length} friends`} icon="arrow.right"
                busy={busy === 'pass'} onPress={() => void pass()} />
            </View>
          )}
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: space.lg, paddingBottom: 40, width: '100%', maxWidth: 520, alignSelf: 'center' },
  header: { gap: 8, marginBottom: 16 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  copy: { flex: 1 },
  name: { ...type.headline, color: colors.text },
  handle: { ...type.caption, color: colors.secondary },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: '#FFFFFF80', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  linkIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  footer: { paddingHorizontal: space.lg, paddingTop: 10, paddingBottom: 12, width: '100%', maxWidth: 520, alignSelf: 'center' },
});
