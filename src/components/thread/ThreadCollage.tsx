import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, LinearTransition, useReducedMotion } from 'react-native-reanimated';
import { ClipPlayer } from '@/components/ClipPlayer';
import type { ChainContribution } from '@/features/chains/api';
import { collageFrames, collageLayout } from '@/features/chains/collage';
import { imageSource } from '@/lib/media';

/** What a tile needs: a full contribution or a feed preview both fit. */
export type CollageClip = Pick<ChainContribution, 'id' | 'position' | 'poster_path' | 'capture_mode'> & { poster_url?: string; video_url?: string };

export const COLLAGE_GAP = 3;
const TILE_RADIUS = 3;
// Size changes glide when a new moment reshapes the collage; nothing bounces.
const glide = LinearTransition.duration(260);

/** One moment. Always shows its poster; mounts a muted player only while it may play. */
const ThreadMomentTile = memo(function ThreadMomentTile({ clip, playing, overflow }: {
  clip: CollageClip; playing: boolean; overflow: number;
}) {
  const poster = clip.poster_url;
  return <View style={styles.tileInner}>
    {poster
      ? <Image source={imageSource(poster, clip.poster_path)} cachePolicy="memory-disk" recyclingKey={clip.id} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
      : <View style={[StyleSheet.absoluteFill, styles.missing]}><SymbolView name="photo" size={18} tintColor="#FFFFFF66" /></View>}
    {playing && clip.video_url && !overflow
      ? <ClipPlayer uri={clip.video_url} poster={poster} posterPath={clip.poster_path} muted contentFit="cover" style={StyleSheet.absoluteFill} />
      : null}
    {clip.capture_mode === 'loop' && !overflow && <View style={styles.loop}><SymbolView name="infinity" size={10} weight="bold" tintColor="#FFFFFF" /></View>}
    {overflow > 0 && <View style={styles.more}><Text style={styles.moreText}>+{overflow}</Text></View>}
  </View>;
});

/**
 * The Thread's living collage. Layout comes from the moment count (see collage.ts); tiles keep
 * their contribution id as key, so a new moment reshapes the grid without remounting players.
 */
export const ThreadCollage = memo(function ThreadCollage({ clips, total, width, playingIds, accessibilityLabel }: {
  clips: CollageClip[];
  /** All moments in the Thread when `clips` is only a preview of them (adds "+N"). */
  total?: number;
  width: number;
  /** Contribution ids allowed to play right now (the feed coordinator decides). */
  playingIds?: ReadonlySet<string>;
  accessibilityLabel?: string;
}) {
  const reduceMotion = useReducedMotion();
  const ordered = useMemo(() => [...clips].sort((a, b) => a.position - b.position), [clips]);
  const layout = useMemo(() => fitLayout(ordered.length, total), [ordered.length, total]);
  const { height, frames } = useMemo(() => collageFrames(layout, width, COLLAGE_GAP), [layout, width]);
  if (!frames.length) return null;
  return <Animated.View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel}
    layout={reduceMotion ? undefined : glide} style={{ width, height }}>
    {frames.map((frame, index) => {
      const clip = ordered[index]!;
      const last = index === frames.length - 1;
      return <Animated.View key={clip.id} layout={reduceMotion ? undefined : glide} entering={reduceMotion ? undefined : FadeIn.duration(220)}
        style={[styles.tile, frame]}>
        <ThreadMomentTile clip={clip} playing={Boolean(playingIds?.has(clip.id))} overflow={last ? layout.overflow : 0} />
      </Animated.View>;
    })}
  </Animated.View>;
});

/** Ids of the first `max` moments in reading order: what the coordinator lets play. */
/** The count's layout when every tile has a clip; otherwise the six-tile preview with "+N". */
function fitLayout(have: number, total = have) {
  const wanted = collageLayout(Math.max(have, total));
  if (wanted.tiles.length <= have) return wanted;
  const preview = collageLayout(have >= 6 ? 7 : have);
  return { ...preview, overflow: Math.max(0, total - preview.tiles.length) };
}

export function playableIds(clips: CollageClip[], max: number, total?: number) {
  const ordered = [...clips].sort((a, b) => a.position - b.position);
  const shown = fitLayout(ordered.length, total);
  const limit = Math.min(max, shown.tiles.length - (shown.overflow ? 1 : 0));
  return new Set(ordered.slice(0, limit).filter((clip) => clip.video_url).map((clip) => clip.id));
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', borderRadius: TILE_RADIUS, overflow: 'hidden', backgroundColor: '#26262B', borderCurve: 'continuous' },
  tileInner: { flex: 1 },
  missing: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#26262B' },
  loop: { position: 'absolute', top: 6, right: 6, width: 20, height: 20, borderRadius: 10, backgroundColor: '#00000059', alignItems: 'center', justifyContent: 'center' },
  more: { ...StyleSheet.absoluteFill, backgroundColor: '#00000073', alignItems: 'center', justifyContent: 'center' },
  moreText: { color: '#FFFFFF', fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
});
