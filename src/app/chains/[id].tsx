import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Directory, File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useLocalSearchParams, useIsFocused } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import * as Notifications from 'expo-notifications';
import {
  ActivityIndicator, Alert, FlatList, Pressable, Share, StyleSheet, Text, useWindowDimensions, View, type ViewToken,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { ClipPlayer } from '@/components/ClipPlayer';
import { Body, EditorialTitle, Eyebrow, PrimaryButton, QuietButton, ScreenHeader, ThreadProgress } from '@/components/thread/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  acceptChainTurn, chainInviteUrl, claimChainSlot, createChainInvite, declineChain, deleteChainClip, finishChain, getChain, reactToChainClip,
  setChainExportConsent, type Chain, type ChainContribution, type ChainReaction,
} from '@/features/chains/api';
import { chainPrompt } from '@/features/chains/prompts';
import { promptBlock, promptReportMedia } from '@/features/clips/safety';
import { clipMediaAvailable, collageExportAvailable, composeCollage, composeRewind } from '@/features/clips/media';
import { collageFrames, collageLayout } from '@/features/chains/collage';
import { MAX_AUTOPLAY, useAutoplayAllowed } from '@/features/playback/autoplay';
import { playableIds, ThreadCollage } from '@/components/thread/ThreadCollage';
import { markThreadSeen } from '@/features/chains/seen';
import { canAddMoment, canPassChain, spotsLeft, useChainView } from '@/features/chains/rules';
import { listFriends, markEntityNotificationsRead, notificationUnreadCount, sendFriendRequest } from '@/features/jello/api';
import { track } from '@/lib/analytics';
import { imageSource, prefetchImages } from '@/lib/media';
import { colors, space, tertiaryText, type } from '@/theme/tokens';

const numberWords = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const reactionIcons: Record<ChainReaction, string> = { heart: '♥', laugh: '😂', fire: '🔥' };
const GAP = 10;

const dateLabel = (value: string) => new Date(value).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });

type Slot = { kind: 'clip'; clip: ChainContribution } | { kind: 'empty'; position: number };

const spotsText = (left: number) => (left === 1 ? '1 spot left' : `${left} spots left`);

function statusLine(chain: Chain, mine: boolean, canPass: boolean) {
  const left = spotsLeft(chain);
  if (chain.status === 'completed') return 'Your Thread is complete.';
  if (mine) return chain.passed_by_name ? `${chain.passed_by_name} passed you this Thread. First come, first served.` : 'Add your moment while a spot is left.';
  if (canPass) return chain.my_position !== null ? 'Your moment is in. Pass it on to fill the spots.' : 'Pass it to your friends, or send a link.';
  if (left === 0) return 'Every spot is taken. Waiting for the last moments.';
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
          ? <ClipPlayer uri={clip.video_url} poster={clip.poster_url} posterPath={clip.poster_path} muted contentFit="cover" style={StyleSheet.absoluteFill} />
          : clip.poster_url ? <Image source={imageSource(clip.poster_url, clip.poster_path)} cachePolicy="memory-disk" recyclingKey={clip.id} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} /> : null}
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
  // Poll only while this screen is on top; pushes and the outbox refresh it otherwise.
  const focused = useIsFocused();
  const chain = useQuery({ queryKey: ['chain', id], queryFn: () => getChain(id), enabled: Boolean(id), refetchInterval: focused ? 30_000 : false });
  const [busy, setBusy] = useState(false);
  const [coverBottom, setCoverBottom] = useState(0);
  const [pastCover, setPastCover] = useState(false);
  // Looking at the Thread clears its "New moment" dot in the feed.
  const seenCount = chain.data?.contribution_count;
  useEffect(() => {
    if (focused && id && seenCount !== undefined) markThreadSeen(id, seenCount);
  }, [focused, id, seenCount]);
  // Seeing the Thread answers its notifications: clear them and refresh the app badge.
  useEffect(() => {
    if (!focused || !id) return;
    void markEntityNotificationsRead(id)
      .then((changed) => changed ? notificationUnreadCount().then((count) => Notifications.setBadgeCountAsync(count)) : undefined)
      .catch(() => undefined);
  }, [focused, id]);
  const friends = useQuery({ queryKey: ['friends', 'chain-pass'], queryFn: listFriends });
  const [requested, setRequested] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [visible, setVisible] = useState<string[]>([]);
  // FlatList needs one stable callback; a lazy state initializer gives that without refs.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ViewToken<Slot>[] }) => {
    setVisible(viewableItems.flatMap((item) => (item.item.kind === 'clip' && item.isViewable ? [item.item.clip.id] : [])).slice(0, MAX_AUTOPLAY));
  });
  const data = useChainView(chain.data, id);
  // Every poster is tiny: warm them all so scrolling the album never shows a blank tile.
  if (data) prefetchImages(data.contributions.map((clip) => ({ url: clip.poster_url, path: clip.poster_path })));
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
  const creator = data.creator_id === me;
  // Open spots, first come first served (see features/chains/rules.ts).
  const mine = canAddMoment(data);
  const canPass = canPassChain(data, me);
  const left = spotsLeft(data);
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
    const decline = () => void declineChain(id).then(() => router.back()).catch(() => router.back());
    // Filled up (or your invitation lapsed) before you joined: say so before anyone records.
    const closed = data.status !== 'active' || left === 0 || data.invite_open === false;
    return (
      <Shell>
        <View style={styles.acceptBody}>
          <Eyebrow>{data.passed_by_name ? `From ${data.passed_by_name}` : 'A Thread for you'}{closed ? '' : ` · ${spotsText(left)}`}</Eyebrow>
          <EditorialTitle size="title">{data.title}</EditorialTitle>
          <Body muted>{closed ? 'This Thread filled up before you got in. Start your own and pass it on.' : instruction}</Body>
          <Text style={styles.acceptCount}>{data.contribution_count} of {data.target_count} moments</Text>
        </View>
        <View style={styles.footer}>
          {closed
            ? <PrimaryButton label="Start your own Thread" icon="plus" onPress={() => router.replace({ pathname: '/chains/new', params: { mode: 'self' } })} />
            : <PrimaryButton label="Join and watch" icon="arrow.right" busy={busy} onPress={() => void accept()} />}
          {!closed && <View style={styles.quietRow}><QuietButton label="Not now" onPress={decline} /></View>}
        </View>
      </Shell>
    );
  }

  // Hold a spot before the camera opens, so nobody faster can take it while you record.
  const addMoment = async () => {
    setBusy(true);
    try {
      await claimChainSlot(id);
      router.push({ pathname: '/(tabs)', params: { chain: id } });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      // Older servers have no claims yet: just record.
      if (/claim_chain_slot|function/i.test(message)) router.push({ pathname: '/(tabs)', params: { chain: id } });
      else Alert.alert(message.includes('full') ? 'This Thread just filled up' : 'Couldn’t start', message.includes('full') ? 'Every spot is taken.' : 'Try again.');
      void refresh();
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
  const removeMine = (clip: ChainContribution) => Alert.alert('Delete your moment?',
    completed ? 'It’s removed from this Thread for everyone.' : 'It’s removed for everyone and your spot opens up. You can add a new one while the Thread is open.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void (async () => {
        setBusy(true);
        try {
          await deleteChainClip(clip.id);
          track('thread_contribution_deleted');
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
          await refresh();
          void queryClient.invalidateQueries({ queryKey: ['chains'] });
        } catch {
          Alert.alert('Not deleted', 'Check your connection and try again.');
        } finally { setBusy(false); }
      })() },
    ]);
  const menu = (clip: ChainContribution) => {
    if (clip.owner_id === me) {
      const next = !clip.export_allowed;
      Alert.alert('Your moment', clip.export_allowed ? 'Included in saved and shared Thread videos.' : 'Left out of saved and shared Thread videos.', [
        { text: next ? 'Allow in saved videos' : 'Leave out of saved videos', onPress: () => void setChainExportConsent(clip.id, next).then(refresh).catch(() => Alert.alert('Not changed', 'Try again.')) },
        { text: 'Delete my moment', style: 'destructive', onPress: () => removeMine(clip) },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    const isFriend = (friends.data ?? []).some((friend) => friend.id === clip.owner_id);
    const addFriend = () => void sendFriendRequest(clip.owner_id).then(() => {
      setRequested((current) => [...current, clip.owner_id]);
      track('thread_friend_request_sent');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      Alert.alert('Request sent', `${clip.display_name} will see it in their inbox.`);
    }).catch((error: unknown) => Alert.alert('Request not sent', error instanceof Error ? error.message : 'Try again.'));
    Alert.alert(clip.display_name, undefined, [
      ...(!isFriend && !requested.includes(clip.owner_id) ? [{ text: 'Add friend', onPress: addFriend }] : []),
      { text: 'Report', onPress: () => promptReportMedia('chain', clip.id, clip.owner_id, clip.display_name, () => void refresh()) },
      { text: `Block ${clip.display_name}`, style: 'destructive', onPress: () => promptBlock(clip.owner_id, clip.display_name, () => void refresh()) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  // Save & share: the classic one-after-another video, or (newer builds) the Living Collage.
  const save = () => {
    if (exporting) return;
    if (!collageExportAvailable()) { void saveAs('sequence'); return; }
    Alert.alert('Save & share', undefined, [
      { text: 'Living Collage', onPress: () => void saveAs('collage') },
      { text: 'One after another', onPress: () => void saveAs('sequence') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  const saveAs = async (style: 'collage' | 'sequence') => {
    if (exporting) return;
    if (!clipMediaAvailable()) return Alert.alert('Update needed', 'Update jello to save this Thread.');
    // A saved Thread is the whole Thread: every moment's owner must allow saving. Nothing is
    // ever dropped quietly; if anyone hasn't allowed it, say who and stop.
    const clips = data.contributions.filter((clip) => clip.video_url);
    const blocked = data.contributions.filter((clip) => !clip.exportable);
    if (blocked.length) {
      const names = [...new Set(blocked.map((clip) => clip.owner_id === me ? 'you' : clip.display_name))];
      return Alert.alert('Can’t save the whole Thread yet',
        `${names.join(', ')} ${names.length === 1 && names[0] !== 'you' ? 'hasn’t' : 'haven’t'} allowed saving their moment. A saved Thread includes everyone, so it can only be saved once every moment is allowed. Long-press your own moment to change yours.`);
    }
    if (clips.length < data.contributions.length) return Alert.alert('Couldn’t load every moment', 'Check your connection and try again.');
    if (clips.length < 2) return Alert.alert('Not enough moments', 'A saved Thread needs at least two moments.');
    const run = async () => {
      setExporting(true);
      track('thread_export_started', { clips: clips.length, style });
      const folder = new Directory(Paths.cache, `chain-${id}`);
      try {
        folder.create({ intermediates: true, idempotent: true });
        const local = await Promise.all(clips.map(async (clip, index) => ({
          uri: (await File.downloadFileAsync(clip.video_url!, new File(folder, `${index}.mp4`), { idempotent: true })).uri,
          caption: clip.display_name,
        })));
        let result: { uri: string };
        if (style === 'collage') {
          // Living Collage: the album's layout on a 1080×1920 page, every moment moving at once.
          const layout = collageLayout(Math.min(local.length, 9));
          const width = 1080 - 72 * 2;
          const { height, frames } = collageFrames(layout, width, 12);
          const top = Math.round((1920 - height) / 2);
          result = await composeCollage(frames.map((frame, index) => ({
            uri: local[index]!.uri, x: 72 + frame.left, y: top + frame.top, width: frame.width, height: frame.height,
          })), { title: data.title, subtitle: `${local.length} moments · ${dateLabel(data.created_at)}`, durationMs: 3000 });
        } else {
          // Classic Thread: clips in order, each with its own aspect ratio. Loops are already
          // forward-and-reverse in the file, so they're joined as they are.
          result = await composeRewind(local, { title: data.title, subtitle: dateLabel(data.created_at), closing: 'jello.\nMemories that move.' });
        }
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
    void run();
  };

  const tileWidth = (Math.min(width, 560) - space.lg * 2 - GAP) / 2;
  const slots: Slot[] = [
    ...data.contributions.map((clip) => ({ kind: 'clip' as const, clip })),
    ...(completed ? [] : Array.from({ length: Math.max(0, data.target_count - data.contribution_count) }, (_, index) => ({
      kind: 'empty' as const, position: data.contribution_count + index + 1,
    }))),
  ];
  const count = data.contributions.length;
  const playable = data.contributions.some((clip) => clip.video_url);

  const header = (
    <View style={styles.header}>
      <Eyebrow>{dateLabel(data.created_at)} · {data.contribution_count} of {data.target_count} moments{!completed ? ` · ${spotsText(left)}` : ''}</Eyebrow>
      <EditorialTitle size="title">{completed ? `${numberWords[count] ?? count} lives.\nOne story.` : data.title}</EditorialTitle>
      <Body muted>{completed ? data.title : instruction}</Body>
      {count > 0 && (
        <Pressable accessibilityRole="button" accessibilityLabel={`Watch all ${count} moments`} onLayout={(event) => setCoverBottom(event.nativeEvent.layout.y + event.nativeEvent.layout.height)}
          onPress={() => router.push({ pathname: '/chains/[id]/preview', params: { id } })} style={({ pressed }) => pressed && styles.pressedCover}>
          <ThreadCollage clips={data.contributions} width={Math.min(width, 560) - space.lg * 2}
            playingIds={autoplay && !pastCover ? playableIds(data.contributions, MAX_AUTOPLAY) : undefined} />
        </Pressable>
      )}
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
          ? <Tile clip={item.clip} me={me} width={tileWidth} chainId={id} playing={autoplay && pastCover && visible.includes(item.clip.id)} onReact={react} onMenu={menu} />
          : <EmptyTile width={tileWidth} first={item.position === data.contribution_count + 1} />}
        ListHeaderComponent={header}
        ListFooterComponent={footerList}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 70 }}
        contentContainerStyle={styles.content}
        // The cover collage plays while it's on screen; the moment grid takes over below it, so
        // the playback budget (MAX_AUTOPLAY) is never doubled.
        onScroll={(event) => { const past = event.nativeEvent.contentOffset.y > coverBottom - 80; if (past !== pastCover) setPastCover(past); }}
        scrollEventThrottle={64}
      />
      <View style={styles.footer}>
        {mine && <PrimaryButton label="Add your moment" icon="camera" busy={busy} onPress={() => void addMoment()} />}
        {canPass && <PrimaryButton label="Pass the Thread" icon="arrow.right" onPress={() => router.push({ pathname: '/chains/[id]/pass', params: { id } })} />}
        {completed && (
          <PrimaryButton label="Start your own Thread" icon="plus" onPress={() => {
            track('thread_started_after_completion');
            router.push({ pathname: '/chains/new', params: { mode: 'self' } });
          }} />
        )}
        <View style={styles.quietRow}>
          {!completed && <QuietButton label="Invite people" disabled={busy} onPress={() => void inviteNew()} />}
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
  pressedCover: { opacity: 0.9 },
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
  footnote: { ...type.caption, color: tertiaryText, marginTop: 6 },
  people: { marginTop: 12, marginBottom: 18 },
  peopleTitle: { ...type.headline, color: colors.text, marginBottom: 4 },
  person: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  personName: { ...type.headline, color: colors.text },
  handle: { ...type.caption, color: colors.secondary, flex: 1 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg, paddingTop: 12, paddingBottom: 34, gap: 4 },
  quietRow: { flexDirection: 'row', justifyContent: 'center', gap: 12, minHeight: 44 },
});
