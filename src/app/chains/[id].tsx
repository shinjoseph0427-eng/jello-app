import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Directory, File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { ClipPlayer } from '@/components/ClipPlayer';
import { ThreadMap } from '@/components/thread/ThreadMap';
import {
  Body, EditorialTitle, Eyebrow, LockedSlot, PrimaryButton, QuietButton, Rule, ScreenHeader, SectionHeading, ThreadCount, ThreadProgress,
} from '@/components/thread/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { chainInviteUrl, createChainInvite, declineChain, finishChain, getChain, passChain, type Chain } from '@/features/chains/api';
import { chainPrompt } from '@/features/chains/prompts';
import { promptBlock, promptReportMedia } from '@/features/clips/safety';
import { clipMediaAvailable, composeRewind } from '@/features/clips/media';
import { listFriends, type Friend } from '@/features/jello/api';
import { track } from '@/lib/analytics';
import { colors, space, tertiaryText, type } from '@/theme/tokens';

const numberWords = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const hoursLeft = (date: string | null, now: number) => {
  if (!date) return null;
  const ms = Date.parse(date) - now;
  if (ms <= 0) return null;
  const hours = Math.ceil(ms / 3_600_000);
  return hours === 1 ? '1 hour left' : `${hours} hours left`;
};

function waitingLine(chain: Chain, mine: boolean, canPass: boolean) {
  const left = chain.target_count - chain.contribution_count;
  if (mine) return chain.passed_by_name ? `${chain.passed_by_name} passed you this Thread.` : 'It’s your turn.';
  if (canPass) return 'Your moment is in. Who should go next?';
  if (chain.turn_status === 'declined' || chain.turn_status === 'expired') return 'The Thread is waiting for someone new.';
  if (left === 1) return 'One more moment until your story is revealed.';
  return 'Who will be next?';
}

export default function ChainDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id;
  const queryClient = useQueryClient();
  const reduceMotion = useReducedMotion();
  const { width } = useWindowDimensions();
  const chain = useQuery({ queryKey: ['chain', id], queryFn: () => getChain(id), enabled: Boolean(id), refetchInterval: 30_000 });
  const friends = useQuery({ queryKey: ['friends', 'chain-pass'], queryFn: listFriends });
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const data = chain.data;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['chain', id] });

  if (chain.isLoading)
    return <Shell><ActivityIndicator color={colors.text} style={styles.loading} /></Shell>;
  if (!data)
    return (
      <Shell>
        <View style={styles.empty}>
          <EditorialTitle size="title">This Thread isn’t available.</EditorialTitle>
          <Body muted>It may have ended, or you’re no longer part of it.</Body>
          {chain.isError && <QuietButton label="Try again" onPress={() => void chain.refetch()} />}
        </View>
      </Shell>
    );

  const mine = data.current_participant_id === me && data.turn_status === 'waiting';
  const creator = data.creator_id === me;
  const canPass = data.status === 'active' && data.current_participant_id === null
    && (data.is_last_contributor || (creator && data.contribution_count === 0));
  const prompt = chainPrompt(data.prompt_key);
  const timeLeft = hoursLeft(data.turn_expires_at, chain.dataUpdatedAt);

  const pass = async (friend: Friend) => {
    setBusy(true);
    try {
      await passChain(id, friend.id);
      track('chain_passed');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setChoosing(false);
      await refresh();
    } catch (error) {
      Alert.alert('Thread not passed', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };
  const inviteNew = async () => {
    setBusy(true);
    try {
      const token = await createChainInvite(id);
      track('chain_invitation_sent');
      await Share.share({ message: `You’re next. Add 3 seconds of your life to “${data.title}”: ${chainInviteUrl(token)}` });
    } catch (error) {
      Alert.alert('Invite not created', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };
  const revealEarly = () => Alert.alert('Reveal now?', `Everyone sees the ${data.contribution_count} moments so far. The Thread can’t continue after this.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Reveal', onPress: () => void (async () => {
      setBusy(true);
      try { await finishChain(id); track('chain_completed'); await refresh(); }
      catch (error) { Alert.alert('Not revealed', error instanceof Error ? error.message : 'Try again.'); }
      finally { setBusy(false); }
    })() },
  ]);
  const decline = () => Alert.alert('Skip this Thread?', 'It goes back to the person who passed it.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Skip', onPress: () => void declineChain(id).then(refresh).catch(() => Alert.alert('Couldn’t skip', 'Try again.')) },
  ]);
  const save = async () => {
    if (exporting) return;
    if (!clipMediaAvailable()) return Alert.alert('Update needed', 'Update jello to save this Thread.');
    const clips = data.contributions.filter((clip) => clip.exportable && clip.video_url);
    if (clips.length < 2) return Alert.alert('Not enough moments', 'At least two people need to allow saving.');
    setExporting(true);
    const folder = new Directory(Paths.cache, `chain-${id}`);
    try {
      folder.create({ intermediates: true, idempotent: true });
      const local = await Promise.all(clips.map(async (clip, index) => ({
        uri: (await File.downloadFileAsync(clip.video_url!, new File(folder, `${index}.mp4`), { idempotent: true })).uri,
        caption: clip.display_name,
      })));
      const result = await composeRewind(local, { title: data.title, subtitle: 'jello thread.', closing: 'jello thread.\nHow far can 3 seconds go?' });
      track('chain_exported', { clips: local.length });
      if (await Sharing.isAvailableAsync()) {
        track('chain_share_sheet_opened');
        await Sharing.shareAsync(result.uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4', dialogTitle: 'Share your Thread' });
      }
    } catch (error) {
      if (__DEV__) console.warn('[Thread] export failed', error);
      Alert.alert('Couldn’t make this Thread', 'Check your connection and try again.');
    } finally {
      try { folder.delete(); } catch {}
      setExporting(false);
    }
  };

  if (data.revealed) {
    const lead = data.contributions[0];
    const count = data.contributions.length;
    const report = (clipId: string, ownerId: string, name: string) => Alert.alert(name, undefined, [
      { text: 'Report', onPress: () => promptReportMedia('chain', clipId, ownerId, name, () => void refresh()) },
      { text: `Block ${name}`, style: 'destructive', onPress: () => promptBlock(ownerId, name, () => void refresh()) },
      { text: 'Cancel', style: 'cancel' },
    ]);
    return (
      <Shell>
        <ScrollView contentContainerStyle={styles.content}>
          <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(500)} style={styles.stack}>
            <Eyebrow>{prompt.title} · {new Date(data.completed_at ?? data.created_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</Eyebrow>
            <EditorialTitle>{`${numberWords[count] ?? count} lives.\nOne story.`}</EditorialTitle>
            <Body muted>{data.title}</Body>
          </Animated.View>
          {lead?.video_url && (
            <Pressable accessibilityRole="button" accessibilityLabel="Watch the whole Thread"
              onPress={() => router.push({ pathname: '/chains/[id]/preview', params: { id } })} style={styles.hero}>
              <ClipPlayer uri={lead.video_url} poster={lead.poster_url} muted contentFit="cover" style={StyleSheet.absoluteFill} />
              <View style={styles.play}><SymbolView name="play.fill" tintColor="#FFFFFF" size={20} /></View>
            </Pressable>
          )}
          <View style={styles.actionsRow}>
            <View style={styles.flex}><PrimaryButton label="Watch" icon="arrow.right" onPress={() => router.push({ pathname: '/chains/[id]/preview', params: { id } })} /></View>
            <View style={styles.flex}><PrimaryButton label="Save & share" icon="square.and.arrow.up" busy={exporting} onPress={() => void save()} /></View>
          </View>
          <Rule style={styles.gap} />
          <SectionHeading title="How it travelled" />
          <ThreadMap chain={data} me={me} />
          <Rule style={styles.gap} />
          <SectionHeading title="Moments" />
          <View style={styles.grid}>
            {data.contributions.map((clip) => (
              <Pressable key={clip.id} accessibilityRole="button" accessibilityLabel={`Moment ${clip.position} by ${clip.display_name}`}
                onLongPress={clip.owner_id === me ? undefined : () => report(clip.id, clip.owner_id, clip.display_name)}
                onPress={() => router.push({ pathname: '/chains/[id]/preview', params: { id, start: String(clip.position) } })}
                style={[styles.thumb, { width: (Math.min(width, 520) - space.lg * 2 - 16) / 3 }]}>
                {clip.poster_url && <Image source={clip.poster_url} style={StyleSheet.absoluteFill} contentFit="cover" />}
                <Text numberOfLines={1} style={styles.thumbName}>{clip.owner_id === me ? 'You' : clip.display_name}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.footnote}>Long-press someone’s moment to report or block.</Text>
        </ScrollView>
      </Shell>
    );
  }

  const slotWidth = Math.floor((Math.min(width, 520) - space.lg * 2 - 8 * 4) / 5);
  const passable = (friends.data ?? []).filter((friend) => friend.id !== me);
  return (
    <Shell>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.stack}>
          <Eyebrow>{mine ? 'Your turn' : 'Mystery Thread'}{timeLeft ? ` · ${timeLeft}` : ''}</Eyebrow>
          <EditorialTitle size="title">{data.title}</EditorialTitle>
          <Body muted>{prompt.key === 'custom' ? data.instruction : prompt.instruction}</Body>
        </View>
        <View style={styles.countBlock}>
          <ThreadCount value={data.contribution_count} total={data.target_count} />
          <ThreadProgress value={data.contribution_count} total={data.target_count} />
          <Text accessibilityLiveRegion="polite" style={styles.waiting}>{waitingLine(data, mine, canPass)}</Text>
        </View>
        <View style={styles.slots}>
          {Array.from({ length: Math.min(data.target_count, 10) }, (_, index) => {
            const position = index + 1;
            const own = data.contributions.find((clip) => clip.position === position);
            if (own?.poster_url)
              return (
                <View key={position} accessible accessibilityLabel="Your moment" style={[styles.ownSlot, { width: slotWidth }]}>
                  <Image source={own.poster_url} style={StyleSheet.absoluteFill} contentFit="cover" />
                </View>
              );
            return <LockedSlot key={position} width={slotWidth} filled={position <= data.contribution_count} />;
          })}
        </View>
        <Text style={styles.footnote}>Moments stay hidden until the last one is in.</Text>
        {choosing && (
          <View style={styles.people}>
            <SectionHeading title="Pass it to" />
            {passable.length === 0 && <Body muted>No friends yet. Send a link instead.</Body>}
            {passable.map((friend) => (
              <Pressable key={friend.id} accessibilityRole="button" accessibilityLabel={`Pass to ${friend.display_name}`}
                disabled={busy} onPress={() => void pass(friend)} style={({ pressed }) => [styles.person, pressed && styles.pressed]}>
                <Text style={styles.personName}>{friend.display_name}</Text>
                <Text style={styles.handle}>@{friend.username}</Text>
                <SymbolView name="arrow.right" tintColor={colors.text} size={16} />
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void inviteNew()} style={({ pressed }) => [styles.person, pressed && styles.pressed]}>
              <Text style={styles.personName}>Someone new</Text>
              <Text style={styles.handle}>Private link · 7 days</Text>
              <SymbolView name="square.and.arrow.up" tintColor={colors.text} size={16} />
            </Pressable>
          </View>
        )}
      </ScrollView>
      <View style={styles.footer}>
        {mine && <PrimaryButton label="Add your 3 seconds" icon="camera" onPress={() => router.push({ pathname: '/(tabs)', params: { chain: id } })} />}
        {canPass && !choosing && <PrimaryButton label="Pass the Thread" icon="arrow.right" onPress={() => setChoosing(true)} />}
        <View style={styles.quietRow}>
          {mine && !creator && <QuietButton label="Skip" onPress={decline} />}
          {creator && data.contribution_count >= 2 && <QuietButton label="Reveal now" disabled={busy} onPress={revealEarly} />}
        </View>
      </View>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AmbientBackground />
      <ScreenHeader title="jello thread." onBack={() => router.back()} />
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  loading: { marginTop: 120 },
  empty: { padding: space.lg, gap: 12, marginTop: 60 },
  content: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: 200, width: '100%', maxWidth: 520, alignSelf: 'center' },
  stack: { gap: 10 },
  countBlock: { marginTop: 36, gap: 14 },
  waiting: { ...type.body, color: colors.text },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 32 },
  ownSlot: { aspectRatio: 9 / 16, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.raised },
  footnote: { ...type.caption, color: tertiaryText, marginTop: 14 },
  people: { marginTop: 36 },
  person: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  personName: { ...type.headline, color: colors.text },
  handle: { ...type.caption, color: colors.secondary, flex: 1 },
  pressed: { opacity: 0.6 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg, paddingTop: 12, paddingBottom: 34, gap: 4 },
  quietRow: { flexDirection: 'row', justifyContent: 'center', gap: 12, minHeight: 44 },
  hero: { marginTop: 28, width: '100%', aspectRatio: 4 / 5, borderRadius: 16, overflow: 'hidden', backgroundColor: '#111' },
  play: { position: 'absolute', right: 14, bottom: 14, width: 40, height: 40, borderRadius: 20, backgroundColor: '#00000059', alignItems: 'center', justifyContent: 'center' },
  actionsRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  flex: { flex: 1 },
  gap: { marginVertical: 28 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { aspectRatio: 9 / 16, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.raised, justifyContent: 'flex-end' },
  thumbName: { color: '#FFFFFF', fontSize: 12, fontWeight: '600', padding: 7, backgroundColor: '#00000040' },
});
