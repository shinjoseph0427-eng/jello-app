import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ClipPlayer } from '@/components/ClipPlayer';
import { FriendAvatarCircle } from '@/components/FriendAvatarCircle';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  declineTogether, getTogetherSession, reactionEmojis, sameMomentRemainingMs, setTogetherReaction,
  type ReactionEmoji, type TogetherContribution, type TogetherSession,
} from '@/features/clips/api';
import { promptBlock, promptReportMedia } from '@/features/clips/safety';
import {
  formatCountdown, togetherSlots, togetherStatus, togetherStatusLabel, togetherTitle, type TogetherSlot,
} from '@/features/clips/together';
import { colors, space } from '@/theme/tokens';

const GAP = 4;

/** 1–4 people share one 4:5 canvas (1 / side by side / 1 over 2 / 2×2); bigger moments use two columns. */
function AdaptiveGrid({ count, width, render }: { count: number; width: number; render: (index: number, w: number, h: number) => ReactNode }) {
  if (count > 4) {
    const w = (width - GAP) / 2;
    return <View style={[styles.wrap, { width, gap: GAP }]}>{Array.from({ length: count }, (_, index) => render(index, w, w * 4 / 3))}</View>;
  }
  const height = Math.round(width * 1.25);
  const half = (width - GAP) / 2;
  const halfH = (height - GAP) / 2;
  if (count === 1) return <View style={{ width, height }}>{render(0, width, height)}</View>;
  if (count === 2) return <View style={[styles.row, { width, height }]}>{render(0, half, height)}{render(1, half, height)}</View>;
  if (count === 3) return (
    <View style={{ width, height, gap: GAP }}>
      {render(0, width, halfH)}
      <View style={styles.row}>{render(1, half, halfH)}{render(2, half, halfH)}</View>
    </View>
  );
  return <View style={[styles.wrap, { width, height, gap: GAP }]}>{Array.from({ length: 4 }, (_, index) => render(index, half, halfH))}</View>;
}

export default function TogetherScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session: auth } = useAuth();
  const userId = auth?.user.id;
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const queryKey = ['together', id];
  const sessionQuery = useQuery({
    queryKey,
    queryFn: () => getTogetherSession(id),
    enabled: Boolean(id && userId),
    staleTime: 10_000,
    refetchInterval: (query) => {
      const data = query.state.data as TogetherSession | null | undefined;
      return data && data.contributions.length < data.participants.filter((person) => !person.declined).length ? 20_000 : 30 * 60_000;
    },
  });
  const data = sessionQuery.data;
  const [now, setNow] = useState(() => Date.now());
  const remaining = data ? sameMomentRemainingMs(data, now) : null;
  const countingDown = remaining !== null && remaining > 0;
  useEffect(() => {
    if (!countingDown) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [countingDown]);
  const [viewer, setViewer] = useState<TogetherSlot | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const gridWidth = Math.min(width - space.md * 2, 520);

  if (!data) {
    return (
      <Screen>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={styles.iconButton}>
            <SymbolView name="chevron.left" tintColor={colors.text} size={18} />
          </Pressable>
        </View>
        {sessionQuery.isLoading ? <ActivityIndicator color={colors.text} style={styles.loading} />
          : <Text style={styles.note}>This moment isn’t available.</Text>}
      </Screen>
    );
  }

  const status = togetherStatus(data, userId, now);
  const slots = togetherSlots(data, userId);
  const mine = slots.find((slot) => slot.isMe);
  const nameFor = (ownerId: string) => ownerId === userId ? 'You' : data.participants.find((person) => person.user_id === ownerId)?.display_name ?? 'Someone';
  const canAdd = status === 'your_turn';
  const capture = () => router.navigate({ pathname: '/(tabs)', params: { together: data.id } });
  const refresh = () => { setRefreshing(true); void sessionQuery.refetch().finally(() => setRefreshing(false)); };
  const afterBlock = () => {
    setViewer(null);
    void queryClient.invalidateQueries({ queryKey: ['together'] });
    void queryClient.invalidateQueries({ queryKey: ['friends'] });
  };
  const decline = () => Alert.alert('Skip this one?', 'Nobody is notified. You can still add your clip later.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Skip', onPress: () => void declineTogether(data.id).then(() => router.back()).catch(() => Alert.alert('Couldn’t skip', 'Try again.')) },
  ]);
  const react = (contribution: TogetherContribution, emoji: ReactionEmoji) => {
    const current = contribution.reactions.find((reaction) => reaction.user_id === userId)?.emoji;
    const next = current === emoji ? null : emoji;
    queryClient.setQueryData<TogetherSession | null>(queryKey, (old) => old && {
      ...old,
      contributions: old.contributions.map((item) => item.id !== contribution.id ? item : {
        ...item,
        reactions: [...item.reactions.filter((reaction) => reaction.user_id !== userId), ...(next && userId ? [{ user_id: userId, emoji: next }] : [])],
      }),
    });
    setViewer((old) => old && old.contribution?.id === contribution.id ? {
      ...old,
      contribution: { ...contribution, reactions: [...contribution.reactions.filter((reaction) => reaction.user_id !== userId), ...(next && userId ? [{ user_id: userId, emoji: next }] : [])] },
    } : old);
    void setTogetherReaction(contribution.id, next)
      .catch(() => Alert.alert('Reaction not saved', 'Check your connection and try again.'))
      .finally(() => void queryClient.invalidateQueries({ queryKey }));
  };

  const renderSlot = (index: number, w: number, h: number) => {
    const slot = slots[index];
    if (!slot) return null;
    const { participant, contribution, isMe } = slot;
    const name = isMe ? 'You' : participant.display_name;
    if (contribution?.video_url) {
      return (
        <Pressable key={participant.user_id} accessibilityRole="button" accessibilityLabel={`${name}’s clip. Open`}
          onPress={() => setViewer(slot)} style={[styles.tile, { width: w, height: h }]}>
          <ClipPlayer uri={contribution.video_url} poster={contribution.poster_url} muted contentFit="cover"
            playing={slots.length <= 6} style={StyleSheet.absoluteFill} />
          <View style={styles.caption}><Text numberOfLines={1} style={styles.captionText}>{name}</Text></View>
        </Pressable>
      );
    }
    if (isMe && canAdd) {
      return (
        <Pressable key={participant.user_id} accessibilityRole="button" accessibilityLabel="Your turn. Record your 3 seconds"
          onPress={capture} style={[styles.tile, styles.center, styles.mineTile, { width: w, height: h }]}>
          <SymbolView name="video.fill" tintColor={colors.text} size={Math.min(30, w / 5)} />
          <Text style={styles.tileName}>Tap to capture</Text>
          <Text style={styles.tileState}>Your turn</Text>
        </Pressable>
      );
    }
    return (
      <View key={participant.user_id} accessible accessibilityLabel={`${name}, ${participant.declined ? 'skipped' : 'waiting'}`}
        style={[styles.tile, styles.center, { width: w, height: h }, participant.declined && styles.declined]}>
        <FriendAvatarCircle name={participant.display_name} avatarPath={participant.avatar_path} personId={participant.user_id}
          size={Math.min(56, Math.max(28, w / 3.2))} />
        <Text numberOfLines={1} style={styles.tileName}>{name}</Text>
        <Text style={styles.tileState}>{participant.declined ? 'Maybe next time' : status === 'ended' ? 'Missed it' : 'Waiting…'}</Text>
      </View>
    );
  };

  const viewerContribution = viewer?.contribution;
  const myReaction = viewerContribution?.reactions.find((reaction) => reaction.user_id === userId)?.emoji;

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.text} onRefresh={refresh} />}>
        <View style={[styles.header, { width: gridWidth }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={styles.iconButton}>
            <SymbolView name="chevron.left" tintColor={colors.text} size={18} />
          </Pressable>
          <View style={styles.titleCopy}>
            <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{togetherTitle(data, userId)}</Text>
            <Text style={styles.subtitle}>
              {data.kind === 'same_moment' ? 'Same Moment' : 'Together'} · {togetherStatusLabel[status]}
            </Text>
          </View>
        </View>
        {data.kind === 'same_moment' && (
          <View style={[styles.banner, { width: gridWidth }]}>
            <Text style={styles.bannerTitle}>Different places. Same moment.</Text>
            <Text accessibilityLiveRegion="polite" style={styles.bannerCopy}>
              {countingDown ? `${formatCountdown(remaining!)} left to add yours` : status === 'complete' ? 'Everyone made it.' : 'The 5 minutes are up.'}
            </Text>
          </View>
        )}
        <AdaptiveGrid count={slots.length} width={gridWidth} render={renderSlot} />
        {canAdd && (
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={capture} style={styles.primary}>
              <GlassCapsule interactive tintColor={INK_GLASS} />
              <SymbolView name="video.fill" tintColor="#FFFFFF" size={16} />
              <Text style={styles.primaryText}>Add your 3 seconds</Text>
            </Pressable>
            {mine && data.created_by !== userId && (
              <Pressable accessibilityRole="button" onPress={decline} style={styles.secondary}>
                <Text style={styles.secondaryText}>Not now</Text>
              </Pressable>
            )}
          </View>
        )}
        <Text style={styles.when}>
          {new Date(data.created_at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
        </Text>
      </ScrollView>

      <Modal visible={Boolean(viewer)} animationType="fade" presentationStyle="fullScreen" onRequestClose={() => setViewer(null)}>
        <SafeAreaProvider>
          <SafeAreaView style={styles.viewer}>
            <View style={styles.viewerHeader}>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setViewer(null)} style={styles.viewerButton}>
                <SymbolView name="xmark" tintColor="#FFFFFF" size={18} />
              </Pressable>
              <Text numberOfLines={1} style={styles.viewerTitle}>{viewer ? (viewer.isMe ? 'You' : viewer.participant.display_name) : ''}</Text>
              {viewer && !viewer.isMe && viewerContribution && (
                <Pressable accessibilityRole="button" accessibilityLabel="Report or block" style={styles.viewerButton}
                  onPress={() => Alert.alert(viewer.participant.display_name, undefined, [
                    { text: 'Report', onPress: () => promptReportMedia('together', viewerContribution.id, viewer.participant.user_id, viewer.participant.display_name, afterBlock) },
                    { text: `Block ${viewer.participant.display_name}`, style: 'destructive', onPress: () => promptBlock(viewer.participant.user_id, viewer.participant.display_name, afterBlock) },
                    { text: 'Cancel', style: 'cancel' },
                  ])}>
                  <SymbolView name="ellipsis" tintColor="#FFFFFF" size={18} />
                </Pressable>
              )}
            </View>
            <View style={styles.viewerMedia}>
              {viewerContribution?.video_url
                ? <ClipPlayer uri={viewerContribution.video_url} poster={viewerContribution.poster_url} style={StyleSheet.absoluteFill} />
                : viewerContribution?.poster_url ? <Image source={viewerContribution.poster_url} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
            </View>
            {viewerContribution && (
              <>
                <View style={styles.reactions}>
                  {reactionEmojis.map((emoji) => {
                    const count = viewerContribution.reactions.filter((reaction) => reaction.emoji === emoji).length;
                    return (
                      <Pressable key={emoji} accessibilityRole="button" accessibilityState={{ selected: myReaction === emoji }}
                        accessibilityLabel={`React ${emoji}${count ? `, ${count}` : ''}`}
                        onPress={() => react(viewerContribution, emoji)} style={[styles.reaction, myReaction === emoji && styles.reactionOn]}>
                        <Text style={styles.reactionEmoji}>{emoji}</Text>
                        {count > 0 && <Text style={styles.reactionCount}>{count}</Text>}
                      </Pressable>
                    );
                  })}
                </View>
                {viewerContribution.reactions.length > 0 && (
                  <Text numberOfLines={2} style={styles.reactedBy}>
                    {viewerContribution.reactions.map((reaction) => `${nameFor(reaction.user_id)} ${reaction.emoji}`).join('  ')}
                  </Text>
                )}
              </>
            )}
          </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: 'center', gap: 16, paddingBottom: 120 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 8, paddingHorizontal: space.md },
  titleCopy: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.4 },
  subtitle: { color: colors.secondary, fontSize: 13, marginTop: 2 },
  iconButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  loading: { marginTop: 60 },
  viewerButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center' },
  note: { color: colors.secondary, fontSize: 15, textAlign: 'center', marginTop: 40 },
  banner: { borderRadius: 18, padding: 14, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, gap: 4 },
  bannerTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  bannerCopy: { color: colors.secondary, fontSize: 14, fontVariant: ['tabular-nums'] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  row: { flexDirection: 'row', gap: GAP },
  tile: { borderRadius: 18, overflow: 'hidden', backgroundColor: colors.raised, borderCurve: 'continuous' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8 },
  mineTile: { borderWidth: 1.5, borderColor: colors.text, borderStyle: 'dashed', backgroundColor: colors.surface },
  declined: { opacity: 0.5 },
  tileName: { color: colors.text, fontSize: 14, fontWeight: '600' },
  tileState: { color: colors.secondary, fontSize: 12 },
  caption: { position: 'absolute', left: 8, bottom: 8, right: 8 },
  captionText: { alignSelf: 'flex-start', color: '#FFFFFF', fontSize: 12, fontWeight: '700', backgroundColor: '#00000080', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3, overflow: 'hidden' },
  actions: { alignItems: 'center', gap: 8 },
  primary: { minHeight: 50, borderRadius: 25, paddingHorizontal: 22, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 8 },
  primaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  secondary: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  secondaryText: { color: colors.secondary, fontSize: 15, fontWeight: '600' },
  when: { color: colors.secondary, fontSize: 12 },
  viewer: { flex: 1, backgroundColor: '#000000' },
  viewerHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: space.md, paddingVertical: 8 },
  viewerTitle: { flex: 1, color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  viewerMedia: { flex: 1 },
  reactions: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 12 },
  reaction: { minWidth: 48, height: 44, borderRadius: 22, paddingHorizontal: 10, backgroundColor: '#1E1E21', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  reactionOn: { backgroundColor: '#FFFFFF2E', borderWidth: 1, borderColor: '#FFFFFF66' },
  reactionEmoji: { fontSize: 20 },
  reactionCount: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  reactedBy: { color: '#FFFFFFCC', fontSize: 12, textAlign: 'center', paddingHorizontal: space.lg, paddingBottom: 12 },
});
