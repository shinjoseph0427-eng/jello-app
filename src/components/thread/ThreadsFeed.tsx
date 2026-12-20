import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { memo, useEffect, useMemo, useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, LayoutAnimation, Platform, Pressable, RefreshControl, StyleSheet, Text, useWindowDimensions, View, type ViewToken } from 'react-native';
import { playableIds, ThreadCollage } from '@/components/thread/ThreadCollage';
import { hasNewMoments, useSeenVersion } from '@/features/chains/seen';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { GlassCapsule } from '@/components/GlassCapsule';
import { ProfileCircle } from '@/components/MainTabHeader';
import { useAuth } from '@/features/auth/AuthProvider';
import { getChain, listMyChains, type ChainSummary } from '@/features/chains/api';
import { summaryCanAdd } from '@/features/chains/rules';
import { MAX_AUTOPLAY, useAutoplayAllowed } from '@/features/playback/autoplay';
import { track } from '@/lib/analytics';
import { imageSource } from '@/lib/media';
import { colors } from '@/theme/tokens';

const GAP = 14;
// Same backdrop as the rest of the app; text follows the theme.
const INK = colors.text;
const INK_SOFT = colors.secondary;

type SortMode = 'smart' | 'recent' | 'fullest' | 'complete';
const SORTS: { mode: SortMode; label: string }[] = [
  { mode: 'smart', label: 'Your turn first' },
  { mode: 'recent', label: 'Most recent' },
  { mode: 'fullest', label: 'Almost complete' },
  { mode: 'complete', label: 'Completed first' },
];
const SORT_KEY = 'jello.thread-sort.v1';
const VIEW_KEY = 'jello.thread-view.v2';
type ThreadView = 'albums' | 'grid' | 'months';
const VIEWS: ThreadView[] = ['albums', 'grid', 'months'];
const VIEW_LABEL: Record<ThreadView, string> = { albums: 'albums', grid: 'grid', months: 'by month' };
// The icon shows where the next tap goes.
const VIEW_ICON: Record<ThreadView, 'rectangle.grid.1x2' | 'square.grid.3x3' | 'calendar'> = { albums: 'rectangle.grid.1x2', grid: 'square.grid.3x3', months: 'calendar' };

type MonthRow = { kind: 'header'; key: string; label: string } | { kind: 'row'; key: string; chains: ChainSummary[] };
/** Newest month first; each month a heading and rows of four. */
function byMonth(chains: ChainSummary[]): MonthRow[] {
  const groups = new Map<string, ChainSummary[]>();
  for (const chain of [...chains].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    const date = new Date(chain.created_at);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    groups.set(key, [...(groups.get(key) ?? []), chain]);
  }
  const rows: MonthRow[] = [];
  for (const [key, list] of groups) {
    const label = new Date(list[0]!.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    rows.push({ kind: 'header', key: `h-${key}`, label });
    for (let i = 0; i < list.length; i += 4) rows.push({ kind: 'row', key: `r-${key}-${i}`, chains: list.slice(i, i + 4) });
  }
  return rows;
}

function order(chains: ChainSummary[], me: string | undefined, mode: SortMode) {
  const recent = (a: ChainSummary, b: ChainSummary) => Date.parse(b.updated_at) - Date.parse(a.updated_at);
  const yourTurn = (chain: ChainSummary) => chain.status === 'active' && (summaryCanAdd(chain) || Boolean(chain.invited));
  const rank = (chain: ChainSummary) => (yourTurn(chain) ? 0 : chain.status === 'active' ? 1 : 2);
  const fill = (chain: ChainSummary) => chain.contribution_count / Math.max(1, chain.target_count);
  const list = [...chains];
  if (mode === 'recent') return list.sort(recent);
  // Closest to done first, among the ones still growing; finished albums after.
  if (mode === 'fullest') return list.sort((a, b) => Number(a.status === 'completed') - Number(b.status === 'completed') || fill(b) - fill(a) || recent(a, b));
  if (mode === 'complete') return list.sort((a, b) => Number(b.status === 'completed') - Number(a.status === 'completed') || recent(a, b));
  return list.sort((a, b) => rank(a) - rank(b) || recent(a, b));
}

// Load a Thread's album before it is opened (on screen, or the moment a finger lands), so the
// detail screen usually renders from cache with no spinner.
const warmThread = (client: QueryClient, id: string) =>
  void client.prefetchQuery({ queryKey: ['chain', id], queryFn: () => getChain(id), staleTime: 20_000 }).catch(() => undefined);

const isYourTurn = (chain: ChainSummary) => chain.status === 'active' && (summaryCanAdd(chain) || Boolean(chain.invited));
const NO_PLAY: ReadonlySet<string> = new Set();

const ThreadCard = memo(function ThreadCard({ chain, width, active, autoplay, onWarm }: {
  chain: ChainSummary; width: number; active: boolean; autoplay: boolean; onWarm: (id: string) => void;
}) {
  // The album itself (posters, people). Cached and shared with the detail screen.
  // The list already carries up to 6 moments per Thread; only an older server needs the per-card fetch.
  const detail = useQuery({ queryKey: ['chain', chain.id], queryFn: () => getChain(chain.id), staleTime: 30_000, enabled: chain.previews === undefined });
  useSeenVersion();
  const clips = useMemo(() => chain.previews ?? detail.data?.contributions ?? [], [chain.previews, detail.data]);
  const count = chain.contribution_count;
  const yourTurn = isYourTurn(chain);
  const complete = chain.status === 'completed';
  const expired = chain.status === 'ended';
  const fresh = !complete && hasNewMoments(chain.id, count);
  const status = complete ? 'Complete' : expired ? 'Expired' : yourTurn ? 'Your turn' : fresh ? 'New moment' : count ? 'In progress' : 'Waiting';
    const playing = useMemo(() => (active && autoplay ? playableIds(clips, MAX_AUTOPLAY, count) : NO_PLAY), [active, autoplay, clips, count]);
  const open = () => router.push({ pathname: '/chains/[id]', params: { id: chain.id } });
  const progressText = complete ? `${count} moments · Complete` : `${count} of ${chain.target_count} moments`;

  const tag = yourTurn ? 'Your turn' : fresh ? 'New' : complete ? 'Complete' : null;
  const small = `${dateLine(chain.created_at)}  ·  ${count}/${chain.target_count}`;
  // The photos are the card: no box, no chrome, just text resting on the collage.
  return <Pressable accessibilityRole="button" accessibilityLabel={`${chain.title}. ${status}. ${progressText}.`}
    onPressIn={() => onWarm(chain.id)} onPress={open} style={({ pressed }) => [{ width }, pressed && styles.pressed]}>
    {count === 0 ? (
      <View style={[styles.emptyAlbum, { height: width * 0.5 }]}>
        <Text style={styles.emptySmall}>{small}</Text>
        <Text numberOfLines={2} style={styles.emptyTitle2}>{chain.title}</Text>
        <Text style={styles.emptySmall}>{yourTurn ? 'Add the first moment' : 'Waiting for the first moment'}</Text>
      </View>
    ) : (
      <View style={styles.album}>
        {clips.length
          ? <ThreadCollage clips={clips} total={count} width={width} playingIds={playing} accessibilityLabel={`${clips.length} moments`} />
          : <View style={{ width, height: width * 0.62 }}>
            {chain.cover_url ? <Image source={imageSource(chain.cover_url, chain.cover_path ?? undefined)} cachePolicy="memory-disk" recyclingKey={chain.id} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} /> : null}
          </View>}
        <View pointerEvents="none" style={styles.shade} />
        {tag && <Text pointerEvents="none" style={styles.tag}>{fresh && !yourTurn ? '● ' : ''}{tag}</Text>}
        <View pointerEvents="none" style={styles.overlay}>
          <Text numberOfLines={2} style={styles.overlayTitle}>{chain.title}</Text>
          <Text style={styles.overlaySmall}>{small}</Text>
        </View>
      </View>
    )}
  </Pressable>;
});

function dateLine(value: string) {
  const date = new Date(value);
  return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${date.toLocaleDateString(undefined, { weekday: 'long' })}`.toUpperCase();
}

/** Gallery view: every Thread as one square, like the Photos grid. Tap opens the album. */
const GalleryTile = memo(function GalleryTile({ chain, size, onWarm }: { chain: ChainSummary; size: number; onWarm: (id: string) => void }) {
  const yourTurn = isYourTurn(chain);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${chain.title}, ${chain.contribution_count} of ${chain.target_count} moments`}
    onPressIn={() => onWarm(chain.id)} onPress={() => router.push({ pathname: '/chains/[id]', params: { id: chain.id } })}
    style={({ pressed }) => [{ width: size, height: size }, styles.galleryTile, pressed && styles.pressed]}>
    {chain.cover_url
      ? <Image source={imageSource(chain.cover_url, chain.cover_path ?? undefined)} cachePolicy="memory-disk" recyclingKey={chain.id} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
      : <Text numberOfLines={3} style={styles.galleryEmpty}>{chain.title}</Text>}
    {chain.contribution_count > 1 && <Text style={styles.galleryCount}>{chain.contribution_count}</Text>}
    {yourTurn && <View style={styles.galleryDot} />}
  </Pressable>;
});

function FeedSkeleton({ width }: { width: number }) {
  return <View style={{ gap: GAP }}>
    {[0, 1].map((key) => <View key={key}>
      <View style={[styles.skeleton, { width, height: width * 0.62 }]} />
    </View>)}
  </View>;
}

/** Moments: your living albums, big, one playing at a time (muted, visible, autoplay allowed). */
export function ThreadsFeed() {
  const { session } = useAuth();
  const me = session?.user.id;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width, 560) - 32;
  const query = useQuery({ queryKey: ['chains', me], queryFn: listMyChains, enabled: Boolean(me), staleTime: 15_000 });
  const [sort, setSort] = useState<SortMode>('smart');
  useEffect(() => {
    void AsyncStorage.getItem(SORT_KEY).then((value) => {
      if (SORTS.some((item) => item.mode === value)) setSort(value as SortMode);
    }).catch(() => undefined);
  }, []);
  const chains = order(query.data ?? [], me, sort);
  const chooseSort = (mode: SortMode) => {
    if (mode === sort) return;
    // Cards glide to their new places instead of jumping.
    LayoutAnimation.configureNext(LayoutAnimation.create(320, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    setSort(mode);
    track('threads_sorted', { mode });
    void AsyncStorage.setItem(SORT_KEY, mode).catch(() => undefined);
  };
  const openSort = () => {
    const labels = SORTS.map((item) => (item.mode === sort ? `✓ ${item.label}` : item.label));
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ title: 'Sort threads', options: [...labels, 'Cancel'], cancelButtonIndex: labels.length },
        (index) => { const item = SORTS[index]; if (item) chooseSort(item.mode); });
    } else {
      Alert.alert('Sort threads', undefined, [...SORTS.map((item, index) => ({ text: labels[index]!, onPress: () => chooseSort(item.mode) })), { text: 'Cancel', style: 'cancel' as const }]);
    }
  };
  const queryClient = useQueryClient();
  // Playback coordinator: one card at a time (the most visible one), at most MAX_AUTOPLAY tiles in
  // it, and only once scrolling has settled. Focus, background, Reduce Motion and the Autoplay
  // setting are folded into useAutoplayAllowed. Every other tile is a cached poster.
  const [activeId, setActiveId] = useState<string>();
  const [settled, setSettled] = useState(true);
  const [settleTimer, setSettleTimer] = useState<ReturnType<typeof setTimeout>>();
  const autoplay = useAutoplayAllowed() && settled;
  const scrollStarted = () => { clearTimeout(settleTimer); setSettled(false); };
  const scrollStopped = () => { clearTimeout(settleTimer); setSettleTimer(setTimeout(() => setSettled(true), 300)); };
  const [refreshing, setRefreshing] = useState(false);
  // FlatList needs a stable callback; a lazy state initializer gives one without touching refs.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ViewToken<ChainSummary>[] }) => {
    const visible = viewableItems.filter((item) => item.isViewable);
    setActiveId(visible[0]?.item.id);
    visible.slice(0, 2).forEach((item) => warmThread(queryClient, item.item.id));
  });
  // Sort button: tap flips between albums and a Photos-style grid; long-press picks the order.
  // Albums → Grid (every Thread, 3 across) → Months (Photos-style, grouped by month) → Albums.
  const [view, setView] = useState<ThreadView>('albums');
  useEffect(() => { void AsyncStorage.getItem(VIEW_KEY).then((value) => { if (VIEWS.includes(value as ThreadView)) setView(value as ThreadView); }).catch(() => undefined); }, []);
  const nextView = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]!;
  const toggleGallery = () => {
    setView(nextView);
    void AsyncStorage.setItem(VIEW_KEY, nextView).catch(() => undefined);
    track('threads_view_changed', { view: nextView });
  };
  const gallery = view !== 'albums';
  const galleryTile = (Math.min(width, 560) - 4) / 3;
  const monthTile = (Math.min(width, 560) - 6) / 4;
  const monthRows = useMemo(() => byMonth(chains), [chains]);
  const [onWarm] = useState(() => (id: string) => warmThread(queryClient, id));
  const refresh = () => {
    setRefreshing(true);
    void query.refetch().finally(() => setRefreshing(false));
  };

  return (
    <View style={styles.screen}>
      <AmbientBackground />
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Text accessibilityRole="header" style={styles.heading}>threads</Text>
        <View style={styles.headerActions}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Show ${VIEW_LABEL[nextView]}`} accessibilityHint="Long-press to change the order" hitSlop={8}
          onPress={toggleGallery} onLongPress={openSort} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
          <GlassCapsule interactive clear />
          <SymbolView name={VIEW_ICON[nextView]} tintColor={INK} size={17} weight="semibold" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Start a Thread" hitSlop={8}
          onPress={() => router.push('/chains/new')} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
          <GlassCapsule interactive clear />
          <SymbolView name="plus" tintColor={INK} size={18} weight="semibold" />
        </Pressable>
        <ProfileCircle size={40} />
        </View>
      </View>
      {view === 'months' ? <FlatList
        key="months"
        data={monthRows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => item.kind === 'header'
          ? <Text accessibilityRole="header" style={styles.monthHeader}>{item.label}</Text>
          : <View style={styles.monthRow}>{item.chains.map((chain) => <GalleryTile key={chain.id} chain={chain} size={monthTile} onWarm={onWarm} />)}</View>}
        contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
        initialNumToRender={12}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={INK} />}
      /> : gallery ? <FlatList
        key="gallery"
        data={chains}
        numColumns={3}
        keyExtractor={(chain) => chain.id}
        renderItem={({ item }) => <GalleryTile chain={item} size={galleryTile} onWarm={onWarm} />}
        columnWrapperStyle={{ gap: 2 }}
        contentContainerStyle={{ gap: 2, paddingBottom: insets.bottom + 110 }}
        initialNumToRender={18}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={INK} />}
      /> : <FlatList
        key="albums"
        data={chains}
        keyExtractor={(chain) => chain.id}
        renderItem={({ item }) => <ThreadCard chain={item} width={cardWidth} active={item.id === activeId} autoplay={autoplay} onWarm={onWarm} />}
        initialNumToRender={3}
        windowSize={5}
        maxToRenderPerBatch={3}
        onScrollBeginDrag={scrollStarted}
        onScrollEndDrag={scrollStopped}
        onMomentumScrollBegin={scrollStarted}
        onMomentumScrollEnd={scrollStopped}
        ItemSeparatorComponent={() => <View style={{ height: GAP }} />}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 110 }, !chains.length && styles.listEmpty]}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 70 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={INK} />}
        ListEmptyComponent={query.isLoading ? <FeedSkeleton width={cardWidth} /> : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{query.isError ? 'Couldn’t load your Threads.' : 'Your stories start here.'}</Text>
            <Text style={styles.emptyCopy}>{query.isError ? 'Pull down to try again.' : 'Different lives. One story. Three seconds each.'}</Text>
            {!query.isError && (
              <Pressable accessibilityRole="button" onPress={() => router.push('/chains/new')} style={({ pressed }) => [styles.emptyButton, pressed && styles.pressed]}>
                <Text style={styles.emptyButtonText}>Start a Thread</Text>
              </Pressable>
            )}
          </View>
        )}
      />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { paddingHorizontal: 20, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { color: INK, fontSize: 34, fontWeight: '800', letterSpacing: -1.4 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  add: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 16, paddingTop: 4, alignItems: 'center' },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  pressed: { opacity: 0.92, transform: [{ scale: 0.99 }] },
  album: { borderRadius: 14, overflow: 'hidden', borderCurve: 'continuous' },
  shade: { ...StyleSheet.absoluteFill, experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0) 22%, rgba(0,0,0,0) 62%, rgba(0,0,0,0.5) 100%)' },
  tag: { position: 'absolute', top: 12, left: 14, color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.4, textShadowColor: '#00000066', textShadowRadius: 6 },
  overlay: { position: 'absolute', left: 14, right: 14, bottom: 12, gap: 3 },
  overlayTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '800', letterSpacing: -0.6, textShadowColor: '#00000059', textShadowRadius: 8 },
  overlaySmall: { color: '#FFFFFFD9', fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textShadowColor: '#00000059', textShadowRadius: 6 },
  emptyAlbum: { borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: '#FFFFFF4D', padding: 16, justifyContent: 'flex-end', gap: 4 },
  emptyTitle2: { color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.6 },
  emptySmall: { color: colors.secondary, fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  skeleton: { borderRadius: 14, backgroundColor: '#FFFFFF0F' },
  monthHeader: { color: INK, fontSize: 20, fontWeight: '800', letterSpacing: -0.5, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 8 },
  monthRow: { flexDirection: 'row', gap: 2, marginBottom: 2 },
  galleryTile: { backgroundColor: '#FFFFFF14', overflow: 'hidden', justifyContent: 'flex-end' },
  galleryEmpty: { color: INK, fontSize: 12, fontWeight: '700', padding: 8 },
  galleryCount: { position: 'absolute', right: 6, bottom: 5, color: '#FFFFFF', fontSize: 12, fontWeight: '800', textShadowColor: '#00000080', textShadowRadius: 4 },
  galleryDot: { position: 'absolute', top: 7, right: 7, width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#00000033' },
  empty: { alignItems: 'center', paddingHorizontal: 28, gap: 10 },
  emptyTitle: { color: INK, fontSize: 28, fontWeight: '800', letterSpacing: -1 },
  emptyCopy: { color: INK_SOFT, fontSize: 16, lineHeight: 22, textAlign: 'center', maxWidth: 300 },
  emptyButton: { marginTop: 14, height: 50, paddingHorizontal: 26, borderRadius: 25, backgroundColor: INK, alignItems: 'center', justifyContent: 'center' },
  emptyButtonText: { color: colors.canvas, fontSize: 16, fontWeight: '700' },
});
