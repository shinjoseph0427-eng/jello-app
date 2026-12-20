import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, useWindowDimensions, View, type ViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { ClipPlayer } from '@/components/ClipPlayer';
import { useAuth } from '@/features/auth/AuthProvider';
import { listMyChains, type ChainSummary } from '@/features/chains/api';
import { colors } from '@/theme/tokens';

const GAP = 14;

function order(chains: ChainSummary[], me: string | undefined) {
  const rank = (chain: ChainSummary) =>
    chain.status === 'active' && chain.current_participant_id === me && chain.turn_status === 'waiting' ? 0 : chain.status === 'active' ? 1 : 2;
  return [...chains].sort((a, b) => rank(a) - rank(b) || Date.parse(b.updated_at) - Date.parse(a.updated_at));
}

function Badge({ label, solid }: { label: string; solid?: boolean }) {
  return <View style={[styles.badge, solid && styles.badgeSolid]}><Text style={[styles.badgeText, solid && styles.badgeTextSolid]}>{label}</Text></View>;
}

function ThreadCard({ chain, me, playing, width }: { chain: ChainSummary; me: string | undefined; playing: boolean; width: number }) {
  const yourTurn = chain.status === 'active' && chain.current_participant_id === me && chain.turn_status === 'waiting';
  const revealed = chain.status === 'completed';
  const date = new Date(chain.updated_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return (
    <Pressable accessibilityRole="button"
      accessibilityLabel={`${chain.title}. ${yourTurn ? 'Your turn' : revealed ? 'Revealed' : 'Hidden'}. ${chain.contribution_count} moments.`}
      onPress={() => router.push({ pathname: '/chains/[id]', params: { id: chain.id } })}
      style={({ pressed }) => [styles.card, { width, height: width * 1.25 }, pressed && styles.pressed]}>
      {chain.cover_video_url && playing
        ? <ClipPlayer uri={chain.cover_video_url} poster={chain.cover_url} muted contentFit="cover" style={StyleSheet.absoluteFill} />
        : chain.cover_url ? <Image source={chain.cover_url} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : null}
      {!revealed && chain.cover_url && <View style={styles.veil} />}
      <View style={styles.shade} />
      <View style={styles.top}>
        {yourTurn ? <Badge solid label="YOUR TURN" /> : revealed ? <Badge label="REVEALED" /> : <Badge label="HIDDEN" />}
      </View>
      {!chain.cover_url && (
        <View style={styles.center}>
          <Text style={styles.bigCount}>{chain.contribution_count}</Text>
          <SymbolView name="lock.fill" tintColor="#FFFFFF80" size={16} />
        </View>
      )}
      <View style={styles.bottom}>
        <Text numberOfLines={2} style={styles.title}>{chain.title}</Text>
        <Text style={styles.meta}>{revealed ? `${chain.contribution_count} people` : `${chain.contribution_count} so far`} · {date}</Text>
      </View>
    </Pressable>
  );
}

/** Moments: just your Threads, big, one playing at a time. One button: start a new one. */
export function ThreadsFeed() {
  const { session } = useAuth();
  const me = session?.user.id;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width, 560) - 32;
  const query = useQuery({ queryKey: ['chains', me], queryFn: listMyChains, enabled: Boolean(me), staleTime: 15_000 });
  const chains = order(query.data ?? [], me);
  const [playingId, setPlayingId] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  // FlatList needs a stable callback; a lazy state initializer gives one without touching refs.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ViewToken<ChainSummary>[] }) => {
    setPlayingId(viewableItems.find((item) => item.isViewable)?.item.id);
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
        <Pressable accessibilityRole="button" accessibilityLabel="Start a Thread" hitSlop={8}
          onPress={() => router.push('/chains/new')} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
          <SymbolView name="plus" tintColor="#FFFFFF" size={18} weight="semibold" />
        </Pressable>
      </View>
      <FlatList
        data={chains}
        keyExtractor={(chain) => chain.id}
        renderItem={({ item }) => <ThreadCard chain={item} me={me} width={cardWidth} playing={item.id === playingId} />}
        ItemSeparatorComponent={() => <View style={{ height: GAP }} />}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 110 }, !chains.length && styles.listEmpty]}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.text} />}
        ListEmptyComponent={query.isLoading ? null : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{query.isError ? 'Couldn’t load your Threads.' : 'No threads yet.'}</Text>
            <Text style={styles.emptyCopy}>{query.isError ? 'Pull down to try again.' : 'Record 3 seconds, pass it to a friend, and watch where it goes.'}</Text>
            {!query.isError && (
              <Pressable accessibilityRole="button" onPress={() => router.push('/chains/new')} style={({ pressed }) => [styles.emptyButton, pressed && styles.pressed]}>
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
  add: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 16, paddingTop: 4, alignItems: 'center' },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  card: { borderRadius: 28, overflow: 'hidden', backgroundColor: '#141414', borderCurve: 'continuous' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  veil: { ...StyleSheet.absoluteFill, backgroundColor: '#00000066' },
  shade: { ...StyleSheet.absoluteFill, experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,0.25) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.6) 100%)' },
  top: { position: 'absolute', top: 16, left: 16, right: 16, flexDirection: 'row' },
  badge: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: '#FFFFFF2E' },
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
  emptyButton: { marginTop: 14, height: 50, paddingHorizontal: 26, borderRadius: 25, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  emptyButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
