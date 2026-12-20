import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Directory, File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Pressable, Share, StyleSheet, Text, useWindowDimensions, View, type ViewToken,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { ClipPlayer } from '@/components/ClipPlayer';
import { Body, EditorialTitle, Eyebrow, PrimaryButton, QuietButton, ScreenHeader, ThreadProgress } from '@/components/thread/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  acceptChainTurn, chainInviteUrl, createChainInvite, declineChain, finishChain, getChain, passChain, reactToChainClip,
  setChainExportConsent, type Chain, type ChainContribution, type ChainReaction,
} from '@/features/chains/api';
import { chainPrompt } from '@/features/chains/prompts';
import { promptBlock, promptReportMedia } from '@/features/clips/safety';
import { clipMediaAvailable, composeRewind } from '@/features/clips/media';
import { listFriends, type Friend } from '@/features/jello/api';
import { MAX_AUTOPLAY, useAutoplayAllowed } from '@/features/playback/autoplay';
import { track } from '@/lib/analytics';
import { colors, space, tertiaryText, type } from '@/theme/tokens';

const numberWords = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const reactionIcons: Record<ChainReaction, string> = { heart: '♥', laugh: '😂', fire: '🔥' };
const GAP = 10;

const hoursLeft = (date: string | null, now: number) => {
  if (!date) return null;
  const ms = Date.parse(date) - now;
  if (ms <= 0) return null;
  const hours = Math.ceil(ms / 3_600_000);
  return hours === 1 ? '1 hour left' : `${hours} hours left`;
};
const dateLabel = (value: string) => new Date(value).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });

type Slot = { kind: 'clip'; clip: ChainContribution } | { kind: 'empty'; position: number };

function statusLine(chain: Chain, mine: boolean, canPass: boolean) {
  const left = chain.target_count - chain.contribution_count;
  if (chain.status === 'completed') return 'Your Thread is complete.';
  if (mine) return chain.passed_by_name ? `${chain.passed_by_name} passed you this Thread.` : 'It’s your turn.';
  if (canPass) return 'Your moment is in. Who should go next?';
  if (chain.turn_status === 'declined' || chain.turn_status === 'expired') return 'The Thread is waiting for someone new.';
  if (left === 1) return 'One more moment to go.';
  return 'Our story is growing.';
}

function Path({ chain, me }: { chain: Chain; me: string | undefined }) {
  const names = chain.contributions.map((clip) => (clip.owner_id === me ? 'You' : clip.display_name));
  const rest = Math.max(0, chain.target_count - names.length);
  const shown = [...names, ...Array.from({ length: Math.min(rest, 4) }, () => '?')];
  return (
    <Text accessibilityLabel={`${names.join(', ')}${rest ? `, then ${rest} more to come` : ''}`} style={styles.path}>
      {shown.map((name, index) => (
        <Text key={index} style={name === '?' ? styles.pathFuture : undefined}>{index ? '  →  ' : ''}{name}</Text>
      ))}
      {rest > 4 ? <Text style={styles.pathFuture}>  …</Text> : null}
    </Text>
  );
}

function Tile({ clip, me, playing, width, chainId, onReact, onMenu }: {
  clip: ChainContribution; me: string | undefined; playing: boolean; width: number; chainId: string;
  onReact: (clip: ChainContribution) => void; onMenu: (clip: ChainContribution) => void;
}) {
  const total = clip.reactions.heart + clip.reactions.laugh + clip.reactions.fire;
  const mine = clip.owner_id === me;
  return (
    <View style={{ width }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Moment ${clip.position} by ${mine ? 'you' : clip.display_name}. Play full screen.`}
        accessibilityHint="Long press for more options"
        onPress={() => {
          track('thread_tile_played', { mode: clip.capture_mode });
          router.push({ pathname: '/chains/[id]/preview', params: { id: chainId, start: String(clip.position) } });
        }}
        onLongPress={() => onMenu(clip)}
        style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
        {clip.video_url && playing
          ? <ClipPlayer uri={clip.video_url} poster={clip.poster_url} muted contentFit="cover" style={StyleSheet.absoluteFill} />
          : clip.poster_url ? <Image source={clip.poster_url} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} /> : null}
        <Text style={styles.tileIndex}>{String(clip.position).padStart(2, '0')}</Text>
        {clip.capture_mode === 'loop' && (
          <View style={styles.loopBadge} accessibilityLabel="Loop">
            <SymbolView name="infinity" tintColor="#FFFFFF" size={13} weight="semibold" />
          </View>
        )}
      </Pressable>
      <View style={styles.tileMeta}>
        <Text numberOfLines={1} style={styles.tileName}>{mine ? 'You' : clip.display_name}</Text>
        <Pressable accessibilityRole="button" disabled={mine} hitSlop={8}
          accessibilityLabel={mine ? `${total} reactions` : clip.reactions.mine ? 'Change your reaction' : 'React'}
          onPress={() => onReact(clip)} style={styles.reactButton}>
          <Text style={[styles.reactText, Boolean(clip.reactions.mine) && styles.reactMine]}>
            {clip.reactions.mine ? reactionIcons[clip.reactions.mine] : '♡'}{total ? ` ${total}` : ''}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function EmptyTile({ width, first }: { width: number; first: boolean }) {
  return (
    <View style={{ width }}>
      <View style={[styles.tile, styles.emptyTile]}>
        <Text style={styles.emptyMark}>?</Text>
      </View>
      <View style={styles.tileMeta}><Text style={styles.emptyName}>{first ? 'Who’s next?' : ' '}</Text></View>
    </View>
  );
}

export default function ChainDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id;
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const autoplay = useAutoplayAllowed();
  const chain = useQuery({ queryKey: ['chain', id], queryFn: () => getChain(id), enabled: Boolean(id), refetchInterval: 30_000 });
  const friends = useQuery({ queryKey: ['friends', 'chain-pass'], queryFn: listFriends });
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [visible, setVisible] = useState<string[]>([]);
  // FlatList needs one stable callback; a lazy state initializer gives that without refs.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ViewToken<Slot>[] }) => {
    setVisible(viewableItems.flatMap((item) => (item.item.kind === 'clip' && item.isViewable ? [item.item.clip.id] : [])).slice(0, MAX_AUTOPLAY));
  });
  const data = chain.data;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['chain', id] });

  if (chain.isLoading)
    return <Shell><ActivityIndicator color={colors.text} style={styles.loading} /></Shell>;
  if (!data)
    return (
      <Shell>
        <View style={styles.emptyState}>
          <EditorialTitle size="title">This Thread isn’t available.</EditorialTitle>
          <Body muted>It may have ended, or you’re no longer part of it.</Body>
          {chain.isError && <QuietButton label="Try again" onPress={() => void chain.refetch()} />}
        </View>
      </Shell>
    );

  const prompt = chainPrompt(data.prompt_key);
  const mine = data.current_participant_id === me && data.turn_status === 'waiting';
  const creator = data.creator_id === me;
  const canPass = data.status === 'active' && data.current_participant_id === null
    && (data.is_last_contributor || (creator && data.contribution_count === 0));
  const timeLeft = hoursLeft(data.turn_expires_at, chain.dataUpdatedAt);
  const completed = data.status === 'completed';
  const instruction = prompt.key === 'custom' ? data.instruction : prompt.instruction;

  // Someone passed this to you and you haven't accepted yet: explain, then let them in.
  if (!data.can_view) {
    const accept = async () => {
      setBusy(true);
      try {
        await acceptChainTurn(id);
        track('chain_invitation_accepted');
        await refresh();
      } catch (error) {
        Alert.alert('Couldn’t join', error instanceof Error ? error.message : 'Try again.');
      } finally {
        setBusy(false);
      }
    };
    const decline = () => void declineChain(id).then(() => router.back()).catch(() => Alert.alert('Couldn’t skip', 'Try again.'));
    return (
      <Shell>
        <View style={styles.acceptBody}>
          <Eyebrow>{data.passed_by_name ? `From ${data.passed_by_name}` : 'A Thread for you'}{timeLeft ? ` · ${timeLeft}` : ''}</Eyebrow>
          <EditorialTitle size="title">{data.title}</EditorialTitle>
          <Body muted>{instruction}</Body>
          <Text style={styles.acceptCount}>{data.contribution_count} of {data.target_count} moments</Text>
          <View style={styles.terms}>
            <Text style={styles.termsLine}>• Everyone in this Thread can watch every moment, including yours.</Text>
            <Text style={styles.termsLine}>• People who join later may be people you don’t know.</Text>
            <Text style={styles.termsLine}>• It stays private to the Thread. You choose whether your clip can be saved outside jello.</Text>
          </View>
        </View>
        <View style={styles.footer}>
          <PrimaryButton label="Join and watch" icon="arrow.right" busy={busy} onPress={() => void accept()} />
          <View style={styles.quietRow}><QuietButton label="Not now" onPress={decline} /></View>
        </View>
      </Shell>
    );
  }

  const pass = async (friend: Friend) => {
    setBusy(true);
    try {
      await passChain(id, friend.id);
      track('chain_passed');
      track('thread_passed');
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
  const finishEarly = () => Alert.alert('Finish this Thread?', `It ends with the ${data.contribution_count} moments it has. Nobody else can join after this.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Finish', onPress: () => void (async () => {
      setBusy(true);
      try { await finishChain(id); track('chain_completed'); track('thread_completed'); await refresh(); }
      catch (error) { Alert.alert('Not finished', error instanceof Error ? error.message : 'Try again.'); }
      finally { setBusy(false); }
    })() },
  ]);
  const decline = () => Alert.alert('Skip this Thread?', 'It goes back to the person who passed it.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Skip', onPress: () => void declineChain(id).then(refresh).catch(() => Alert.alert('Couldn’t skip', 'Try again.')) },
  ]);
  const react = (clip: ChainContribution) => {
    const choose = async (value: ChainReaction | null) => {
      try {
        await reactToChainClip(clip.id, value);
        if (value) track('thread_reaction_added', { kind: value });
        void Haptics.selectionAsync().catch(() => undefined);
        await refresh();
      } catch {
        Alert.alert('Reaction not saved', 'Try again.');
      }
    };
    Alert.alert(`React to ${clip.display_name}`, undefined, [
      ...(['heart', 'laugh', 'fire'] as const).map((value) => ({ text: reactionIcons[value], onPress: () => void choose(value) })),
      ...(clip.reactions.mine ? [{ text: 'Remove reaction', style: 'destructive' as const, onPress: () => void choose(null) }] : []),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };
  const menu = (clip: ChainContribution) => {
    if (clip.owner_id === me) {
      const next = !clip.export_allowed;
      Alert.alert('Your moment', clip.export_allowed ? 'Included in saved and shared Thread videos.' : 'Left out of saved and shared Thread videos.', [
        { text: next ? 'Allow in saved videos' : 'Leave out of saved videos', onPress: () => void setChainExportConsent(clip.id, next).then(refresh).catch(() => Alert.alert('Not changed', 'Try again.')) },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    Alert.alert(clip.display_name, undefined, [
      { text: 'Report', onPress: () => promptReportMedia('chain', clip.id, clip.owner_id, clip.display_name, () => void refresh()) },
      { text: `Block ${clip.display_name}`, style: 'destructive', onPress: () => promptBlock(clip.owner_id, clip.display_name, () => void refresh()) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  const save = async () => {
    if (exporting) return;
    if (!clipMediaAvailable()) return Alert.alert('Update needed', 'Update jello to save this Thread.');
    const clips = data.contributions.filter((clip) => clip.exportable && clip.video_url);
    const left = data.contributions.length - clips.length;
    if (clips.length < 2) return Alert.alert('Not enough moments', 'At least two people need to allow saving.');
    const run = async () => {
      setExporting(true);
      track('thread_export_started', { clips: clips.length });
      const folder = new Directory(Paths.cache, `chain-${id}`);
      try {
        folder.create({ intermediates: true, idempotent: true });
        const local = await Promise.all(clips.map(async (clip, index) => ({
          uri: (await File.downloadFileAsync(clip.video_url!, new File(folder, `${index}.mp4`), { idempotent: true })).uri,
          caption: clip.display_name,
        })));
        // Classic Thread: clips in order, each with its own aspect ratio. Loops are already
        // forward-and-reverse in the file, so they're joined as they are.
        const result = await composeRewind(local, { title: data.title, subtitle: dateLabel(data.created_at), closing: 'jello.\nMemories that move.' });
        track('chain_exported', { clips: local.length });
        track('thread_export_completed', { clips: local.length });
        if (await Sharing.isAvailableAsync()) {
          track('thread_share_sheet_opened');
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
    if (left > 0)
      Alert.alert('Some moments stay private', `${left} ${left === 1 ? 'person hasn’t' : 'people haven’t'} allowed saving. Their moments are left out.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Continue', onPress: () => void run() },
      ]);
    else void run();
  };

  const tileWidth = (Math.min(width, 560) - space.lg * 2 - GAP) / 2;
  const slots: Slot[] = [
    ...data.contributions.map((clip) => ({ kind: 'clip' as const, clip })),
    ...(completed ? [] : Array.from({ length: Math.max(0, data.target_count - data.contribution_count) }, (_, index) => ({
      kind: 'empty' as const, position: data.contribution_count + index + 1,
    }))),
  ];
  const passable = (friends.data ?? []).filter((friend) => friend.id !== me
    && !data.contributions.some((clip) => clip.owner_id === friend.id));
  const count = data.contributions.length;
  const playable = data.contributions.some((clip) => clip.video_url);

  const header = (
    <View style={styles.header}>
      <Eyebrow>{dateLabel(data.created_at)} · {data.contribution_count} of {data.target_count} moments{!completed && timeLeft ? ` · ${timeLeft}` : ''}</Eyebrow>
      <EditorialTitle size="title">{completed ? `${numberWords[count] ?? count} lives.\nOne story.` : data.title}</EditorialTitle>
      <Body muted>{completed ? data.title : instruction}</Body>
      <ThreadProgress value={data.contribution_count} total={data.target_count} />
      <Path chain={data} me={me} />
      <Text accessibilityLiveRegion="polite" style={styles.status}>{statusLine(data, mine, canPass)}</Text>
      {playable && (
        <View style={styles.actions}>
          <View style={styles.flex}>
            <PrimaryButton label="Play full Thread" icon="play.fill" onPress={() => router.push({ pathname: '/chains/[id]/preview', params: { id } })} />
          </View>
          {completed && (
            <View style={styles.flex}><PrimaryButton label="Save & share" icon="square.and.arrow.up" busy={exporting} onPress={() => void save()} /></View>
          )}
        </View>
      )}
    </View>
  );
  const footerList = (
    <View>
      {choosing && (
        <View style={styles.people}>
          <Text style={styles.peopleTitle}>Pass it to</Text>
          {passable.length === 0 && <Body muted>No friends to pass to. Send a link instead.</Body>}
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
      <Text style={styles.footnote}>Long-press a moment to report or block. Long-press yours to choose whether it can be saved.</Text>
    </View>
  );

  return (
    <Shell>
      <FlatList
        data={slots}
        numColumns={2}
        keyExtractor={(slot) => (slot.kind === 'clip' ? slot.clip.id : `empty-${slot.position}`)}
        columnWrapperStyle={styles.row}
        renderItem={({ item }) => item.kind === 'clip'
          ? <Tile clip={item.clip} me={me} width={tileWidth} chainId={id} playing={autoplay && visible.includes(item.clip.id)} onReact={react} onMenu={menu} />
          : <EmptyTile width={tileWidth} first={item.position === data.contribution_count + 1} />}
        ListHeaderComponent={header}
        ListFooterComponent={footerList}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 70 }}
        contentContainerStyle={styles.content}
      />
      <View style={styles.footer}>
        {mine && <PrimaryButton label="Add your moment" icon="camera" onPress={() => router.push({ pathname: '/(tabs)', params: { chain: id } })} />}
        {canPass && !choosing && <PrimaryButton label="Pass the Thread" icon="arrow.right" onPress={() => setChoosing(true)} />}
        {completed && (
          <PrimaryButton label="Start your own Thread" icon="plus" onPress={() => {
            track('thread_started_after_completion');
            router.push('/chains/new');
          }} />
        )}
        <View style={styles.quietRow}>
          {mine && !creator && <QuietButton label="Skip" onPress={decline} />}
          {creator && !completed && data.contribution_count >= 2 && <QuietButton label="Finish now" disabled={busy} onPress={finishEarly} />}
        </View>
      </View>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AmbientBackground />
      <ScreenHeader title="thread" onBack={() => router.back()} />
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  loading: { marginTop: 120 },
  emptyState: { padding: space.lg, gap: 12, marginTop: 60 },
  content: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: 200, width: '100%', maxWidth: 560, alignSelf: 'center' },
  header: { gap: 12, marginBottom: 24 },
  path: { ...type.caption, color: colors.text, marginTop: 4 },
  pathFuture: { color: tertiaryText },
  status: { ...type.body, color: colors.secondary },
  actions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  flex: { flex: 1 },
  row: { gap: GAP, marginBottom: 18 },
  tile: { width: '100%', aspectRatio: 3 / 4, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.raised, borderCurve: 'continuous' },
  pressed: { opacity: 0.8 },
  tileIndex: { position: 'absolute', left: 10, top: 9, color: '#FFFFFF', fontSize: 12, fontWeight: '700', letterSpacing: 0.4, fontVariant: ['tabular-nums'], textShadowColor: '#00000059', textShadowRadius: 6 },
  loopBadge: { position: 'absolute', right: 8, top: 8, width: 26, height: 26, borderRadius: 13, backgroundColor: '#00000047', alignItems: 'center', justifyContent: 'center' },
  tileMeta: { flexDirection: 'row', alignItems: 'center', marginTop: 8, minHeight: 22 },
  tileName: { ...type.caption, color: colors.text, fontWeight: '600', flex: 1 },
  reactButton: { paddingLeft: 8, minHeight: 22, justifyContent: 'center' },
  reactText: { ...type.caption, color: colors.secondary, fontVariant: ['tabular-nums'] },
  reactMine: { color: colors.text },
  emptyTile: { backgroundColor: 'transparent', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, alignItems: 'center', justifyContent: 'center' },
  emptyMark: { color: tertiaryText, fontSize: 28, fontWeight: '300' },
  emptyName: { ...type.caption, color: tertiaryText },
  acceptBody: { paddingHorizontal: space.lg, paddingTop: space.lg, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  acceptCount: { ...type.headline, color: colors.text, marginTop: 12 },
  terms: { marginTop: 18, gap: 10 },
  termsLine: { ...type.body, color: colors.secondary },
  footnote: { ...type.caption, color: tertiaryText, marginTop: 6 },
  people: { marginTop: 12, marginBottom: 18 },
  peopleTitle: { ...type.headline, color: colors.text, marginBottom: 4 },
  person: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  personName: { ...type.headline, color: colors.text },
  handle: { ...type.caption, color: colors.secondary, flex: 1 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg, paddingTop: 12, paddingBottom: 34, gap: 4 },
  quietRow: { flexDirection: 'row', justifyContent: 'center', gap: 12, minHeight: 44 },
});
