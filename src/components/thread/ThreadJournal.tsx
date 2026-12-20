import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ChainSummary } from '@/features/chains/api';
import { colors, space, tertiaryText, type } from '@/theme/tokens';

const open = (id: string) => router.push({ pathname: '/chains/[id]', params: { id } });

function ThreadTile({ chain, label, large }: { chain: ChainSummary; label: string; large?: boolean }) {
  const revealed = chain.status === 'completed';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${chain.title}, ${label}`} onPress={() => open(chain.id)}
      style={({ pressed }) => [styles.tile, large && styles.tileLarge, pressed && styles.pressed]}>
      <View style={[styles.cover, large && styles.coverLarge]}>
        {chain.cover_url ? <Image source={chain.cover_url} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        {!revealed && <View style={styles.lock}><SymbolView name={chain.cover_url ? 'lock.fill' : 'link'} tintColor={chain.cover_url ? '#FFFFFF' : colors.secondary} size={14} /></View>}
      </View>
      <Text numberOfLines={1} style={styles.title}>{chain.title}</Text>
      <Text numberOfLines={1} style={styles.meta}>{label}</Text>
    </Pressable>
  );
}

/** Threads at the top of Moments: your turn first, then active, then revealed. Quiet and typographic. */
export function ThreadJournal({ chains, userId }: { chains: ChainSummary[]; userId: string | undefined }) {
  const yourTurn = chains.filter((chain) => chain.status === 'active' && chain.current_participant_id === userId && chain.turn_status === 'waiting');
  const active = chains.filter((chain) => chain.status === 'active' && !yourTurn.includes(chain));
  const revealed = chains.filter((chain) => chain.status === 'completed');
  return (
    <View style={styles.wrap}>
      {yourTurn.map((chain) => (
        <Pressable key={chain.id} accessibilityRole="button" accessibilityLabel={`Your turn: ${chain.title}`} onPress={() => open(chain.id)}
          style={({ pressed }) => [styles.turn, pressed && styles.pressed]}>
          <View style={styles.turnDot} />
          <View style={styles.flex}>
            <Text style={styles.eyebrow}>Your turn</Text>
            <Text numberOfLines={1} style={styles.turnTitle}>{chain.title}</Text>
          </View>
          <SymbolView name="arrow.right" tintColor={colors.text} size={16} />
        </Pressable>
      ))}
      <Section title="Active Threads" action={{ label: 'Start one', onPress: () => router.push('/chains/new') }}>
        {active.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {active.map((chain) => <ThreadTile key={chain.id} chain={chain} label={`${chain.contribution_count} moments · hidden`} />)}
          </ScrollView>
        ) : <Text style={styles.empty}>Start a Thread and see how far 3 seconds go.</Text>}
      </Section>
      {revealed.length > 0 && (
        <Section title="Revealed">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {revealed.map((chain) => <ThreadTile key={chain.id} large chain={chain} label={`${chain.contribution_count} lives · one story`} />)}
          </ScrollView>
        </Section>
      )}
    </View>
  );
}

function Section({ title, action, children }: { title: string; action?: { label: string; onPress: () => void }; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
        {action && <Pressable accessibilityRole="button" hitSlop={10} onPress={action.onPress}><Text style={styles.action}>{action.label}</Text></Pressable>}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 24, paddingBottom: 8 },
  flex: { flex: 1 },
  pressed: { opacity: 0.65 },
  turn: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  turnDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.text },
  eyebrow: { ...type.eyebrow, color: colors.secondary },
  turnTitle: { ...type.headline, color: colors.text, marginTop: 2 },
  section: { gap: 12 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  sectionTitle: { ...type.headline, color: colors.text },
  action: { ...type.caption, color: colors.text, textDecorationLine: 'underline' },
  row: { gap: 12, paddingRight: space.md },
  tile: { width: 112, gap: 4 },
  tileLarge: { width: 168 },
  cover: { width: '100%', aspectRatio: 9 / 16, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  coverLarge: { aspectRatio: 4 / 5 },
  lock: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000026' },
  title: { ...type.caption, color: colors.text, fontWeight: '600', marginTop: 4 },
  meta: { ...type.caption, color: tertiaryText },
  empty: { ...type.body, color: colors.secondary },
});
