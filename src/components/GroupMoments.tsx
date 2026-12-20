import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { GroupGrid, timeAgo } from '@/components/GroupGrid';
import { groupReactionEmojis, setGroupReaction, type FriendGroup, type GroupPost, type GroupReactionEmoji } from '@/features/groups/api';
import { buildGroupSlots, groupDayPostsQuery, groupDaysQuery, groupMembersQuery, localDayKey, type GroupSlot } from '@/features/groups/queries';
import { colors, space } from '@/theme/tokens';
import { ClipPlayer } from '@/components/ClipPlayer';
import { deleteGroupPost, ensureRewind, listRewinds } from '@/features/clips/api';
import { wakeNotificationWorker } from '@/features/jello/api';
import { promptBlock, promptReportMedia } from '@/features/clips/safety';

function dayLabel(dayKey: string, todayKey: string) {
  if (dayKey === todayKey) return 'Today';
  const [year, month, day] = dayKey.split('-').map(Number);
  const date = new Date(year!, month! - 1, day!);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (localDayKey(yesterday) === dayKey) return 'Yesterday';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** A group's shared space: today's adaptive grid, then earlier days as shared memories. */
export function GroupMoments({ group, userId }: { group: FriendGroup; userId: string | undefined }) {
  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();
  const todayKey = localDayKey();
  const [dayKey, setDayKey] = useState(todayKey);
  const [viewer, setViewer] = useState<{ slot: GroupSlot; index: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [viewerPage, setViewerPage] = useState(0);
  // Builds yesterday's Daily and last week's Weekly Rewind once (if there's enough), then lists them.
  const rewinds = useQuery({
    queryKey: ['rewinds', group.id],
    queryFn: async () => {
      const built = await Promise.allSettled([ensureRewind(group.id, 'day'), ensureRewind(group.id, 'week')]);
      if (built.some((result) => result.status === 'fulfilled' && result.value)) wakeNotificationWorker();
      return listRewinds(group.id);
    },
    staleTime: 10 * 60_000,
  });
  const members = useQuery(groupMembersQuery(group.id));
  const posts = useQuery(groupDayPostsQuery(group.id, dayKey));
  const days = useQuery(groupDaysQuery(group.id));
  const isToday = dayKey === todayKey;
  const allSlots = buildGroupSlots(members.data ?? [], posts.data ?? [], userId);
  // Past days show who took part. Today shows everyone, with "Waiting..." for people who haven't posted yet.
  const slots = isToday ? allSlots : allSlots.filter((slot) => slot.latest);
  const gridWidth = Math.min(width - space.md * 2, 520);
  const pastDays = (days.data ?? []).filter((day) => day.day !== todayKey);

  const refresh = () => {
    setRefreshing(true);
    void Promise.all([members.refetch(), posts.refetch(), days.refetch()]).finally(() => setRefreshing(false));
  };
  const openSlot = (slot: GroupSlot) => {
    if (slot.latest) { setViewerPage(0); setViewer({ slot, index: 0 }); }
    else if (slot.isMe && isToday) router.navigate({ pathname: '/(tabs)', params: { group: group.id } });
  };
  const react = (post: GroupPost, emoji: GroupReactionEmoji) => {
    const mine = post.reactions.find((reaction) => reaction.user_id === userId)?.emoji;
    const next = mine === emoji ? null : emoji;
    const { queryKey } = groupDayPostsQuery(group.id, dayKey);
    queryClient.setQueryData(queryKey, (items) => items?.map((item) => item.id !== post.id ? item : {
      ...item,
      reactions: [...item.reactions.filter((reaction) => reaction.user_id !== userId), ...(next && userId ? [{ user_id: userId, emoji: next }] : [])],
    }));
    void setGroupReaction(post.id, next)
      .catch(() => Alert.alert('Reaction not saved', 'Check your connection and try again.'))
      .finally(() => void queryClient.invalidateQueries({ queryKey }));
  };

  const viewerPosts = viewer
    ? (posts.data ?? []).filter((post) => post.owner_id === viewer.slot.member.user_id)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    : [];
  const afterBlock = () => {
    setViewer(null);
    void queryClient.invalidateQueries({ queryKey: ['group-posts', group.id] });
    void queryClient.invalidateQueries({ queryKey: ['group-members', group.id] });
    void queryClient.invalidateQueries({ queryKey: ['friends'] });
  };
  const safetyOptions = (post: GroupPost | undefined, ownerId: string) => {
    const name = nameFor(ownerId);
    Alert.alert(name, undefined, [
      ...(post ? [{ text: 'Report', onPress: () => promptReportMedia('group_post', post.id, ownerId, name, afterBlock) }] : []),
      { text: `Block ${name}`, style: 'destructive' as const, onPress: () => promptBlock(ownerId, name, afterBlock) },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };
  const removeOwnPost = (post: GroupPost) => Alert.alert('Remove this from the group?', 'It will be removed for everyone in the group.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => {
      void deleteGroupPost(post.id).then(() => {
        setViewer(null);
        void queryClient.invalidateQueries({ queryKey: ['group-posts', group.id] });
        void queryClient.invalidateQueries({ queryKey: ['group-days', group.id] });
      }).catch(() => Alert.alert('Couldn’t remove it', 'Try again.'));
    } },
  ]);
  const replyTo = (post: GroupPost) => {
    setViewer(null);
    router.navigate({ pathname: '/(tabs)', params: { reply: post.id } });
  };
  const nameFor = (ownerId: string) => ownerId === userId ? 'You'
    : members.data?.find((member) => member.user_id === ownerId)?.display_name ?? 'Former member';

  return (
    <ScrollView contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.text} onRefresh={refresh} />}>
      <View style={[styles.titleRow, { width: gridWidth }]}>
        <View style={styles.titleCopy}>
          <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{group.name}</Text>
          <Text style={styles.subtitle}>
            {dayLabel(dayKey, todayKey)} · {group.member_count} {group.member_count === 1 ? 'member' : 'members'}
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`${group.name} members and settings`}
          onPress={() => router.push({ pathname: '/groups/[id]', params: { id: group.id } })} style={styles.iconButton}>
          <SymbolView name="person.2.fill" tintColor={colors.text} size={18} />
        </Pressable>
      </View>

      {members.isLoading || (posts.isLoading && !posts.data) ? <ActivityIndicator color={colors.text} style={styles.loading} />
        : members.isError || posts.isError ? (
          <Pressable accessibilityRole="button" onPress={refresh} style={styles.retry}>
            <Text style={styles.note}>Could not load this group. Tap to retry.</Text>
          </Pressable>
        ) : slots.length ? (
          <GroupGrid slots={slots} width={gridWidth} now={posts.dataUpdatedAt || Date.parse(group.joined_at)}
            waitingLabel={isToday ? 'Waiting...' : ''} onPressSlot={openSlot} />
        ) : (
          <Text style={styles.note}>Nothing was shared this day.</Text>
        )}

      {group.member_count < 2 && isToday && (
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/groups/[id]', params: { id: group.id } })}
          style={styles.invite}>
          <GlassCapsule interactive tintColor={INK_GLASS} />
          <SymbolView name="person.badge.plus" tintColor="#FFFFFF" size={17} />
          <Text style={styles.inviteText}>Invite people to {group.name}</Text>
        </Pressable>
      )}

      {(pastDays.length > 0 || !isToday) && (
        <View style={{ width: gridWidth, gap: 10 }}>
          <Text accessibilityRole="header" style={styles.section}>Shared memories</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
            {!isToday && (
              <Pressable accessibilityRole="button" onPress={() => setDayKey(todayKey)} style={[styles.day, styles.todayChip]}>
                <Text style={styles.dayText}>Today</Text>
              </Pressable>
            )}
            {pastDays.map((day) => {
              const selected = day.day === dayKey;
              return (
                <Pressable key={day.day} accessibilityRole="button" accessibilityState={{ selected }}
                  accessibilityLabel={`${dayLabel(day.day, todayKey)}, ${day.post_count} moments from ${day.participant_count} people`}
                  onPress={() => setDayKey(day.day)} style={[styles.day, selected && styles.daySelected]}>
                  {day.cover_url && <Image source={day.cover_url} style={StyleSheet.absoluteFill} contentFit="cover" />}
                  <Text style={styles.dayText}>{dayLabel(day.day, todayKey)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      {(rewinds.data?.length ?? 0) > 0 && (
        <View style={{ width: gridWidth, gap: 10 }}>
          <Text accessibilityRole="header" style={styles.section}>Rewinds</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
            {rewinds.data!.map((rewind) => (
              <Pressable key={rewind.id} accessibilityRole="button"
                accessibilityLabel={`${rewind.period === 'week' ? 'Weekly' : 'Daily'} Rewind, ${rewind.clip_count} clips`}
                onPress={() => router.push({ pathname: '/rewind/[id]', params: { id: rewind.id } })} style={[styles.day, styles.rewindCard]}>
                {rewind.cover_url && <Image source={rewind.cover_url} style={StyleSheet.absoluteFill} contentFit="cover" />}
                <SymbolView name="play.fill" tintColor="#FFFFFF" size={18} style={styles.rewindPlay} />
                <Text style={styles.dayText}>{rewind.period === 'week' ? 'Week' : dayLabel(rewind.period_start, todayKey)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      <Modal visible={Boolean(viewer)} animationType="fade" presentationStyle="fullScreen" onRequestClose={() => setViewer(null)}>
        <SafeAreaProvider>
          <SafeAreaView style={styles.viewer}>
            <View style={styles.viewerHeader}>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setViewer(null)} style={styles.viewerButton}>
                <SymbolView name="xmark" tintColor="#FFFFFF" size={18} />
              </Pressable>
              <Text numberOfLines={1} style={styles.viewerTitle}>{viewer ? nameFor(viewer.slot.member.user_id) : ''}</Text>
              {viewer && !viewer.slot.isMe && (
                <Pressable accessibilityRole="button" accessibilityLabel="Report or block"
                  onPress={() => safetyOptions(viewerPosts[viewerPage], viewer.slot.member.user_id)} style={styles.viewerButton}>
                  <SymbolView name="ellipsis" tintColor="#FFFFFF" size={18} />
                </Pressable>
              )}
              {viewer?.slot.isMe && viewerPosts[viewerPage] && (
                <Pressable accessibilityRole="button" accessibilityLabel="Remove from group"
                  onPress={() => removeOwnPost(viewerPosts[viewerPage]!)} style={styles.viewerButton}>
                  <SymbolView name="trash" tintColor="#FFFFFF" size={17} />
                </Pressable>
              )}
            </View>
            <FlatList data={viewerPosts} horizontal pagingEnabled keyExtractor={(post) => post.id}
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(event) => setViewerPage(Math.round(event.nativeEvent.contentOffset.x / width))}
              renderItem={({ item, index }) => {
                const mine = item.reactions.find((reaction) => reaction.user_id === userId)?.emoji;
                const counts = groupReactionEmojis.map((emoji) => ({ emoji, count: item.reactions.filter((reaction) => reaction.emoji === emoji).length }));
                return (
                  <View style={{ width, flex: 1 }}>
                    <View style={styles.viewerPhoto}>
                      {item.media_type === 'video' && item.video_url
                        ? <ClipPlayer uri={item.video_url} poster={item.url} playing={index === viewerPage} style={StyleSheet.absoluteFill} />
                        : item.url ? <Image source={item.url} style={StyleSheet.absoluteFill} contentFit="contain" /> : <ActivityIndicator color="#FFFFFF" />}
                    </View>
                    {item.reply_to_post_id && <Text style={styles.replyNote}>Reply</Text>}
                    <Text style={styles.viewerTime}>
                      {new Date(item.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      {' · '}{timeAgo(item.created_at, posts.dataUpdatedAt)} ago
                    </Text>
                    <View style={styles.reactions}>
                      {counts.map(({ emoji, count }) => (
                        <Pressable key={emoji} accessibilityRole="button" accessibilityState={{ selected: mine === emoji }}
                          accessibilityLabel={`React ${emoji}${count ? `, ${count}` : ''}`}
                          onPress={() => react(item, emoji)} style={[styles.reaction, mine === emoji && styles.reactionOn]}>
                          <Text style={styles.reactionEmoji}>{emoji}</Text>
                          {count > 0 && <Text style={styles.reactionCount}>{count}</Text>}
                        </Pressable>
                      ))}
                    </View>
                    <Pressable accessibilityRole="button" onPress={() => replyTo(item)} style={styles.replyButton}>
                      <SymbolView name="arrowshape.turn.up.left.fill" tintColor="#000000" size={15} />
                      <Text style={styles.replyButtonText}>Reply with a clip</Text>
                    </Pressable>
                    {item.reactions.length > 0 && (
                      <Text numberOfLines={2} style={styles.reactedBy}>
                        {item.reactions.map((reaction) => `${nameFor(reaction.user_id)} ${reaction.emoji}`).join('  ')}
                      </Text>
                    )}
                  </View>
                );
              }} />
          </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: 'center', gap: 16, paddingBottom: 140 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleCopy: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.4 },
  subtitle: { color: colors.secondary, fontSize: 13, marginTop: 2 },
  iconButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  loading: { marginTop: 40 },
  retry: { minHeight: 44, justifyContent: 'center' },
  viewerButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center' },
  note: { color: colors.secondary, fontSize: 15, textAlign: 'center', marginTop: 24 },
  invite: { minHeight: 46, borderRadius: 23, paddingHorizontal: 18, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 8 },
  inviteText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  section: { color: colors.text, fontSize: 17, fontWeight: '700' },
  days: { gap: 8 },
  day: { width: 74, height: 96, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.raised, justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 6 },
  daySelected: { borderWidth: 2, borderColor: colors.text },
  todayChip: { justifyContent: 'center', paddingBottom: 0 },
  dayText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700', backgroundColor: '#00000080', borderRadius: 6, paddingHorizontal: 5, overflow: 'hidden' },
  viewer: { flex: 1, backgroundColor: '#000000' },
  viewerHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: space.md, paddingVertical: 8 },
  viewerTitle: { flex: 1, color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  viewerPhoto: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  viewerTime: { color: '#FFFFFFA6', fontSize: 13, textAlign: 'center', marginTop: 10 },
  reactions: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 12 },
  reaction: { minWidth: 48, height: 44, borderRadius: 22, paddingHorizontal: 10, backgroundColor: '#1E1E21', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  reactionOn: { backgroundColor: '#FFFFFF2E', borderWidth: 1, borderColor: '#FFFFFF66' },
  reactionEmoji: { fontSize: 20 },
  reactionCount: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  replyNote: { color: '#FFFFFFA6', fontSize: 12, fontWeight: '700', textAlign: 'center', marginTop: 6 },
  replyButton: { alignSelf: 'center', minHeight: 44, borderRadius: 22, paddingHorizontal: 18, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  replyButtonText: { color: '#000000', fontWeight: '800', fontSize: 15 },
  rewindCard: { width: 96, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, backgroundColor: '#2A2A2C' },
  rewindPlay: { position: 'absolute', top: 36, alignSelf: 'center' },
  reactedBy: { color: '#FFFFFF99', fontSize: 12, textAlign: 'center', paddingHorizontal: space.lg, paddingBottom: 12 },
});
