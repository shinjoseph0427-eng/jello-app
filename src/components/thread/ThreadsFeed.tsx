import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, LayoutAnimation, Platform, Pressable, RefreshControl, StyleSheet, Text, useWindowDimensions, View, type ViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { ClipPlayer } from '@/components/ClipPlayer';
import { GlassCapsule } from '@/components/GlassCapsule';
import { LightMesh } from '@/components/LightMesh';
import { ProfileCircle } from '@/components/MainTabHeader';
import { INK_GLASS } from '@/components/thread/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { getChain, listMyChains, type ChainSummary } from '@/features/chains/api';
import { summaryCanAdd } from '@/features/chains/rules';
import { useAutoplayAllowed } from '@/features/playback/autoplay';
import { track } from '@/lib/analytics';
import { imageSource } from '@/lib/media';
import { colors } from '@/theme/tokens';

const GAP = 14;

type SortMode = 'smart' | 'recent' | 'fullest' | 'complete';
const SORTS: { mode: SortMode; label: string }[] = [
  { mode: 'smart', label: 'Your turn first' },
  { mode: 'recent', label: 'Most recent' },
  { mode: 'fullest', label: 'Almost complete' },
  { mode: 'complete', label: 'Completed first' },
];
const SORT_KEY = 'jello.thread-sort.v1';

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

function Badge({ label, solid, light }: { label: string; solid?: boolean; light?: boolean }) {
  // light: over the mesh card, where white text would vanish.
  return (
    <View style={[styles.badge, light && styles.badgeLight, solid && (light ? styles.badgeInk : styles.badgeSolid)]}>
      <Text style={[styles.badgeText, light && styles.ink, solid && (light ? styles.badgeTextOnInk : styles.badgeTextSolid)]}>{label}</Text>
    </View>
  );
}

// Load a Thread's album before it is opened (on screen, or the moment a finger lands), so the
// detail screen usually renders from cache with no spinner.
const warmThread = (client: QueryClient, id: string) =>
  void client.prefetchQuery({ queryKey: ['chain', id], queryFn: () => getChain(id), staleTime: 20_000 }).catch(() => undefined);

function ThreadCard({ chain, me, playing, width, onWarm }: { chain: ChainSummary; me: string | undefined; playing: boolean; width: number; onWarm: (id: string) => void }) {
  // Yours to add (or you were passed it): first come, first served, so it goes on top.
  const yourTurn = chain.status === 'active' && (summaryCanAdd(chain) || Boolean(chain.invited));
  const left = chain.spots_left ?? Math.max(0, chain.target_count - chain.contribution_count);
  const complete = chain.status === 'completed';
  const date = new Date(chain.updated_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  const label = complete ? 'COMPLETE' : yourTurn ? (left === 1 ? '1 SPOT LEFT' : 'ADD YOURS') : 'GROWING';
  return (
    <Pressable accessibilityRole="button"
      accessibilityLabel={`${chain.title}. ${label.toLowerCase()}. ${chain.contribution_count} of ${chain.target_count} moments.`}
      onPressIn={() => onWarm(chain.id)}
      onPress={() => router.push({ pathname: '/chains/[id]', params: { id: chain.id } })}
      style={({ pressed }) => [styles.card, { width, height: width * 1.25 }, pressed && styles.pressed]}>
      {!chain.cover_url && <><LightMesh /><GlassCapsule clear radius={28} /></>}
      {chain.cover_video_url && playing
        ? <ClipPlayer uri={chain.cover_video_url} poster={chain.cover_url} posterPath={chain.cover_path ?? undefined} muted contentFit="cover" style={StyleSheet.absoluteFill} />
        : chain.cover_url ? <Image source={imageSource(chain.cover_url, chain.cover_path ?? undefined)} cachePolicy="memory-disk" recyclingKey={chain.id} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : null}
      {chain.cover_url && <View style={styles.shade} />}
      <View style={styles.top}>
        <Badge solid={yourTurn} light={!chain.cover_url} label={label} />
        {chain.cover_mode === 'loop' && <View style={styles.loop}><SymbolView name="infinity" tintColor="#FFFFFF" size={13} weight="semibold" /></View>}
      </View>
      {!chain.cover_url && (
        <View style={styles.center}>
          <Text style={[styles.bigCount, styles.ink]}>{chain.contribution_count}</Text>
          <Text style={[styles.bigCaption, styles.inkMuted]}>{yourTurn ? 'Add the first moment' : 'Waiting for the first moment'}</Text>
        </View>
      )}
      <View style={styles.bottom}>
        <Text style={[styles.date, !chain.cover_url && styles.inkMuted]}>{date}</Text>
        <Text numberOfLines={2} style={[styles.title, !chain.cover_url && styles.ink]}>{chain.title}</Text>
        <View style={styles.progress}>
          {Array.from({ length: chain.target_count }, (_, index) => (
            <View key={index} style={[styles.tick, !chain.cover_url && styles.tickInk, index < chain.contribution_count && (chain.cover_url ? styles.tickOn : styles.tickInkOn)]} />
          ))}
        </View>
        <Text style={[styles.meta, !chain.cover_url && styles.inkMuted]}>{chain.contribution_count} of {chain.target_count} moments</Text>
      </View>
    </Pressable>
  );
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
  const [playingId, setPlayingId] = useState<string>();
  const autoplay = useAutoplayAllowed();
  const [refreshing, setRefreshing] = useState(false);
  // FlatList needs a stable callback; a lazy state initializer gives one without touching refs.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ViewToken<ChainSummary>[] }) => {
    const visible = viewableItems.filter((item) => item.isViewable);
    setPlayingId(visible[0]?.item.id);
    visible.slice(0, 2).forEach((item) => warmThread(queryClient, item.item.id));
  });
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
        <Pressable accessibilityRole="button" accessibilityLabel={`Sort threads, ${SORTS.find((item) => item.mode === sort)?.label}`} hitSlop={8}
          onPress={openSort} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
          <GlassCapsule interactive tintColor={INK_GLASS} />
          <SymbolView name="arrow.up.arrow.down" tintColor="#FFFFFF" size={17} weight="semibold" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Start a Thread" hitSlop={8}
          onPress={() => router.push('/chains/new')} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
          <GlassCapsule interactive tintColor={INK_GLASS} />
          <SymbolView name="plus" tintColor="#FFFFFF" size={18} weight="semibold" />
        </Pressable>
        <ProfileCircle size={40} />
        </View>
      </View>
      <FlatList
        data={chains}
        keyExtractor={(chain) => chain.id}
        renderItem={({ item }) => <ThreadCard chain={item} me={me} width={cardWidth} playing={autoplay && item.id === playingId} onWarm={(id) => warmThread(queryClient, id)} />}
        ItemSeparatorComponent={() => <View style={{ height: GAP }} />}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 110 }, !chains.length && styles.listEmpty]}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.text} />}
        ListEmptyComponent={query.isLoading ? null : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{query.isError ? 'Couldn’t load your Threads.' : 'No threads yet.'}</Text>
            <Text style={styles.emptyCopy}>{query.isError ? 'Pull down to try again.' : 'Capture three seconds, pass it on, and watch your album grow.'}</Text>
            {!query.isError && (
              <Pressable accessibilityRole="button" onPress={() => router.push('/chains/new')} style={({ pressed }) => [styles.emptyButton, pressed && styles.pressed]}>
                <GlassCapsule interactive tintColor={INK_GLASS} />
                <Text style={styles.emptyButtonText}>Start a thread</Text>
              </Pressable>
            )}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { paddingHorizontal: 20, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { color: colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -1.4 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  add: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 16, paddingTop: 4, alignItems: 'center' },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  card: { borderRadius: 28, overflow: 'hidden', backgroundColor: colors.raised, borderCurve: 'continuous' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  shade: { ...StyleSheet.absoluteFill, experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,0.25) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.6) 100%)' },
  top: { position: 'absolute', top: 16, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  loop: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#00000047', alignItems: 'center', justifyContent: 'center' },
  bigCaption: { color: '#FFFFFFD0', fontSize: 14, fontWeight: '600' },
  date: { color: '#FFFFFFCC', fontSize: 13, fontWeight: '600' },
  progress: { flexDirection: 'row', gap: 4, marginTop: 8 },
  tick: { flex: 1, height: 2, borderRadius: 1, backgroundColor: '#FFFFFF40' },
  tickOn: { backgroundColor: '#FFFFFF' },
  badge: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: '#FFFFFF2E' },
  badgeLight: { backgroundColor: '#17171714' },
  badgeInk: { backgroundColor: colors.text },
  badgeTextOnInk: { color: '#FFFFFF' },
  ink: { color: colors.text },
  inkMuted: { color: colors.secondary },
  tickInk: { backgroundColor: '#17171726' },
  tickInkOn: { backgroundColor: colors.text },
  badgeSolid: { backgroundColor: '#FFFFFF' },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  badgeTextSolid: { color: '#000000' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 8 },
  bigCount: { color: '#FFFFFF', fontSize: 96, fontWeight: '800', letterSpacing: -4, fontVariant: ['tabular-nums'] },
  bottom: { position: 'absolute', left: 20, right: 20, bottom: 20, gap: 4 },
  title: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', letterSpacing: -0.9, lineHeight: 31 },
  meta: { color: '#FFFFFFCC', fontSize: 14, fontWeight: '600' },
  empty: { alignItems: 'center', paddingHorizontal: 28, gap: 10 },
  emptyTitle: { color: colors.text, fontSize: 28, fontWeight: '800', letterSpacing: -1 },
  emptyCopy: { color: colors.secondary, fontSize: 16, lineHeight: 22, textAlign: 'center', maxWidth: 300 },
  emptyButton: { marginTop: 14, height: 50, paddingHorizontal: 26, borderRadius: 25, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  emptyButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
