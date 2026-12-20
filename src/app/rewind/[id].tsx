import { videoSource } from '@/lib/media';
import { useQuery } from '@tanstack/react-query';
import { useEventListener } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getRewind, type RewindClipRow, type RewindDetail } from '@/features/clips/api';
import { clipMediaAvailable, composeRewind } from '@/features/clips/media';
import { track } from '@/lib/analytics';
import { space } from '@/theme/tokens';

const REWIND_CLOSING = 'Another week, together.';

function periodTitle(rewind: Pick<RewindDetail, 'period' | 'period_start' | 'period_end'>) {
  const start = new Date(`${rewind.period_start}T12:00:00`);
  if (rewind.period === 'day') return start.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const end = new Date(`${rewind.period_end}T12:00:00`);
  const format = (date: Date) => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${format(start)} – ${format(end)}`;
}

const clipCaption = (clip: RewindClipRow) =>
  `${clip.display_name} · ${new Date(clip.created_at).toLocaleDateString(undefined, { weekday: 'short' })}`;

/** Plays the Rewind's clips back to back, then the closing card. */
function RewindPlayer({ rewind, onFinished }: { rewind: RewindDetail; onFinished: () => void }) {
  const clips = rewind.clips.filter((clip) => clip.video_url);
  const [index, setIndex] = useState(0);
  const [showTitle, setShowTitle] = useState(true);
  const player = useVideoPlayer(clips[0]?.video_url ? videoSource(clips[0].video_url) : null, (instance) => {
    instance.loop = false;
    instance.play();
  });
  useEffect(() => {
    const timer = setTimeout(() => setShowTitle(false), 1800);
    return () => clearTimeout(timer);
  }, []);
  useEventListener(player, 'playToEnd', () => {
    const next = index + 1;
    const clip = clips[next];
    if (!clip?.video_url) { onFinished(); return; }
    setIndex(next);
    void player.replaceAsync(videoSource(clip.video_url)).then(() => player.play());
  });
  const current = clips[index];
  return (
    <View style={StyleSheet.absoluteFill}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
      <View style={styles.progress}>
        {clips.map((clip, position) => <View key={clip.id} style={[styles.progressBar, position <= index && styles.progressOn]} />)}
      </View>
      {showTitle && (
        <View pointerEvents="none" style={styles.titleCard}>
          <Text style={styles.titleCardText}>{rewind.period === 'week' ? 'Your week' : 'Your day'}</Text>
          <Text style={styles.titleCardSub}>{rewind.group_name} · {periodTitle(rewind)}</Text>
        </View>
      )}
      {current && !showTitle && (
        <View pointerEvents="none" style={styles.captionWrap}><Text style={styles.caption}>{clipCaption(current)}</Text></View>
      )}
    </View>
  );
}

export default function RewindScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: rewind, isLoading } = useQuery({ queryKey: ['rewind', id], queryFn: () => getRewind(id), enabled: Boolean(id), staleTime: 20 * 60_000 });
  const [finished, setFinished] = useState(false);
  const [playKey, setPlayKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [viewed, setViewed] = useState(false);
  if (rewind && !viewed) {
    setViewed(true);
    track('rewind_viewed', { period: rewind.period, clips: rewind.clips.length });
  }

  const replay = () => { setFinished(false); setPlayKey((key) => key + 1); };

  const exportRewind = async () => {
    if (!rewind || exporting) return;
    if (!clipMediaAvailable()) { Alert.alert('Update needed', 'Update jello to save Rewinds.'); return; }
    const exportable = rewind.clips.filter((clip) => clip.exportable && clip.video_url);
    if (!exportable.length) { Alert.alert('Nothing to save', 'The people in this Rewind keep their clips inside jello.'); return; }
    setExporting(true);
    const folder = new Directory(Paths.cache, `rewind-${rewind.id}`);
    try {
      folder.create({ intermediates: true, idempotent: true });
      const local = await Promise.all(exportable.map(async (clip, position) => {
        const file = await File.downloadFileAsync(clip.video_url!, new File(folder, `${position}.mp4`), { idempotent: true });
        return { uri: file.uri, caption: clipCaption(clip) };
      }));
      const result = await composeRewind(local, {
        title: rewind.period === 'week' ? 'Your week' : 'Your day',
        subtitle: `${rewind.group_name} · ${periodTitle(rewind)}`,
        closing: rewind.period === 'week' ? REWIND_CLOSING : 'Another day, together.',
      });
      track('rewind_generated', { period: rewind.period, clips: local.length });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(result.uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4', dialogTitle: 'Share your Rewind' });
        track('rewind_shared', { period: rewind.period });
      }
    } catch (error) {
      if (__DEV__) console.warn('[Rewind] Export failed', error);
      Alert.alert('Couldn’t save this Rewind', 'Check your connection and try again.');
    } finally {
      try { folder.delete(); } catch { /* already gone */ }
      setExporting(false);
    }
  };

  const skipped = rewind ? rewind.clips.filter((clip) => !clip.exportable).length : 0;

  return (
    <View style={styles.screen}>
      {rewind && rewind.clips.length > 0 ? (
        finished ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Replay Rewind" onPress={replay} style={styles.closing}>
            <Text style={styles.closingText}>{rewind.period === 'week' ? REWIND_CLOSING : 'Another day, together.'}</Text>
            <View style={styles.replay}>
              <SymbolView name="arrow.counterclockwise" tintColor="#FFFFFF" size={16} />
              <Text style={styles.replayText}>Watch again</Text>
            </View>
          </Pressable>
        ) : (
          <RewindPlayer key={playKey} rewind={rewind} onFinished={() => setFinished(true)} />
        )
      ) : isLoading ? <ActivityIndicator color="#FFFFFF" style={styles.loading} />
        : <Text style={styles.note}>This Rewind isn’t available.</Text>}
      <SafeAreaView edges={['top']} style={styles.top} pointerEvents="box-none">
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.back()} style={styles.iconButton}>
          <SymbolView name="xmark" tintColor="#FFFFFF" size={18} />
        </Pressable>
      </SafeAreaView>
      {rewind && (
        <SafeAreaView edges={['bottom']} style={styles.bottom}>
          <Pressable accessibilityRole="button" disabled={exporting} onPress={() => void exportRewind()} style={[styles.share, exporting && styles.disabled]}>
            {exporting ? <ActivityIndicator color="#000000" /> : <SymbolView name="square.and.arrow.up" tintColor="#000000" size={16} />}
            <Text style={styles.shareText}>{exporting ? 'Making your Rewind…' : 'Save or share'}</Text>
          </Pressable>
          {skipped > 0 && <Text style={styles.consent}>
            {skipped === 1 ? '1 clip stays in jello' : `${skipped} clips stay in jello`} because its owner keeps Rewind exports off.
          </Text>}
        </SafeAreaView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  loading: { marginTop: 160 },
  note: { color: '#FFFFFFD0', fontSize: 15, textAlign: 'center', marginTop: 160 },
  top: { position: 'absolute', top: 0, right: 0, paddingHorizontal: space.md, paddingTop: 8 },
  iconButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#242426CC', alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  progress: { position: 'absolute', top: 64, left: space.md, right: 72, flexDirection: 'row', gap: 4 },
  progressBar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: '#FFFFFF40' },
  progressOn: { backgroundColor: '#FFFFFF' },
  titleCard: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000073', gap: 8, padding: 32 },
  titleCardText: { color: '#FFFFFF', fontSize: 40, fontWeight: '900', letterSpacing: -1 },
  titleCardSub: { color: '#FFFFFFD9', fontSize: 16, fontWeight: '600', textAlign: 'center' },
  captionWrap: { position: 'absolute', bottom: 150, left: 0, right: 0, alignItems: 'center' },
  caption: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', backgroundColor: '#00000080', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, overflow: 'hidden' },
  closing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 22, padding: 32, backgroundColor: '#000000' },
  closingText: { color: '#FFFFFF', fontSize: 34, fontWeight: '900', textAlign: 'center', letterSpacing: -0.8 },
  replay: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  replayText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', gap: 8, paddingBottom: 12 },
  share: { minHeight: 50, borderRadius: 25, paddingHorizontal: 22, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 8 },
  shareText: { color: '#000000', fontWeight: '800', fontSize: 16 },
  disabled: { opacity: 0.6 },
  consent: { color: '#FFFFFFCC', fontSize: 12, textAlign: 'center', paddingHorizontal: space.lg },
});
