import { useQuery } from '@tanstack/react-query';
import { useEventListener } from 'expo';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/features/auth/AuthProvider';
import { getChain, type ChainContribution } from '@/features/chains/api';
import { track } from '@/lib/analytics';
import { type } from '@/theme/tokens';

type Playable = ChainContribution & { video_url: string };

// expo-video players are native objects; setting a property is the documented way to control them.
const setPlayerMuted = (player: VideoPlayer, value: boolean) => { player.muted = value; };

function Player({ clips, startAt, me, onEnd }: { clips: Playable[]; startAt: number; me: string | undefined; onEnd: () => void }) {
  const [index, setIndex] = useState(startAt);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const player = useVideoPlayer({ uri: clips[startAt]!.video_url }, (instance) => {
    instance.loop = false;
    instance.play();
  });
  useEffect(() => { setPlayerMuted(player, muted); }, [muted, player]);
  const go = (next: number) => {
    if (next < 0) next = 0;
    const clip = clips[next];
    if (!clip) return onEnd();
    setIndex(next);
    setPaused(false);
    void player.replaceAsync({ uri: clip.video_url }).then(() => player.play());
  };
  useEventListener(player, 'playToEnd', () => go(index + 1));
  const togglePause = () => {
    if (paused) player.play();
    else player.pause();
    setPaused(!paused);
  };
  const current = clips[index]!;
  return (
    <View style={StyleSheet.absoluteFill}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
      {/* Tap left/right thirds to step, middle to pause. */}
      <View style={styles.zones}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous moment" style={styles.zone} onPress={() => go(index - 1)} />
        <Pressable accessibilityRole="button" accessibilityLabel={paused ? 'Play' : 'Pause'} style={styles.zoneWide} onPress={togglePause} />
        <Pressable accessibilityRole="button" accessibilityLabel="Next moment" style={styles.zone} onPress={() => go(index + 1)} />
      </View>
      <View pointerEvents="none" style={styles.bars}>
        {clips.map((clip, position) => <View key={clip.id} style={[styles.bar, position <= index && styles.barOn]} />)}
      </View>
      {paused && <View pointerEvents="none" style={styles.pauseMark}><SymbolView name="pause.fill" tintColor="#FFFFFF" size={28} /></View>}
      <Text pointerEvents="none" accessibilityLiveRegion="polite" style={styles.name}>
        {current.owner_id === me ? 'You' : current.display_name} · {current.position}{current.capture_mode === 'loop' ? ' · Loop' : ''}
      </Text>
      <Pressable accessibilityRole="switch" accessibilityState={{ checked: !muted }} accessibilityLabel={muted ? 'Sound off' : 'Sound on'}
        onPress={() => setMuted((value) => !value)} style={styles.mute}>
        <SymbolView name={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} tintColor="#FFFFFF" size={16} />
      </Pressable>
    </View>
  );
}

export default function ChainPreview() {
  const { id, start } = useLocalSearchParams<{ id: string; start?: string }>();
  const reduceMotion = useReducedMotion();
  const me = useAuth().session?.user.id;
  const { data, isLoading } = useQuery({ queryKey: ['chain', id], queryFn: () => getChain(id) });
  const [ended, setEnded] = useState(false);
  const [round, setRound] = useState(0);
  const loaded = Boolean(data);
  useEffect(() => {
    if (!loaded) return;
    track('chain_previewed');
    track('thread_full_playback_started');
  }, [loaded]);
  const clips = (data?.contributions ?? []).filter((clip): clip is Playable => Boolean(clip.video_url));
  const startAt = Math.max(0, clips.findIndex((clip) => String(clip.position) === start));
  return (
    <View style={styles.screen}>
      {isLoading ? <ActivityIndicator color="#FFFFFF" style={styles.loading} />
        : !data?.can_view || !clips.length ? <Text style={styles.empty}>Nothing to watch yet.</Text>
        : ended ? (
          <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(400)} style={styles.end}>
            <Text style={styles.endMark}>{data.status === 'completed' ? `${clips.length} lives. One story.` : `${clips.length} of ${data.target_count} so far`}</Text>
            <Text style={styles.endTitle}>{data.status === 'completed' ? 'Memories that move.' : 'Our story is growing.'}</Text>
            <Pressable accessibilityRole="button" onPress={() => { setEnded(false); setRound((value) => value + 1); }} style={styles.replay}>
              <SymbolView name="arrow.counterclockwise" tintColor="#FFFFFF" size={15} />
              <Text style={styles.replayText}>Watch again</Text>
            </Pressable>
          </Animated.View>
        ) : <Player key={round} clips={clips} startAt={round ? 0 : startAt} me={me} onEnd={() => { track('thread_full_playback_completed', { clips: clips.length }); setEnded(true); }} />}
      <SafeAreaView edges={['top']} style={styles.close}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.back()} style={styles.closeButton}>
          <SymbolView name="xmark" tintColor="#FFFFFF" size={16} />
        </Pressable>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  loading: { marginTop: 200 },
  empty: { color: '#FFFFFFB3', textAlign: 'center', marginTop: 200, paddingHorizontal: 32 },
  zones: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
  zone: { flex: 1 },
  zoneWide: { flex: 1.4 },
  bars: { position: 'absolute', top: 62, left: 18, right: 72, flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 2, borderRadius: 1, backgroundColor: '#FFFFFF40' },
  barOn: { backgroundColor: '#FFFFFF' },
  pauseMark: { position: 'absolute', alignSelf: 'center', top: '46%' },
  mute: { position: 'absolute', right: 18, bottom: 52, width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center' },
  name: { position: 'absolute', bottom: 64, alignSelf: 'center', color: '#FFFFFF', fontSize: 14, fontWeight: '600', letterSpacing: 0.3 },
  close: { position: 'absolute', right: 14, top: 0 },
  closeButton: { width: 44, height: 44, borderRadius: 22, marginTop: 6, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center' },
  end: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 },
  endMark: { color: '#FFFFFF', fontSize: 18, fontWeight: '600', letterSpacing: -0.3 },
  endTitle: { ...type.title, color: '#FFFFFF', textAlign: 'center' },
  replay: { marginTop: 18, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 16 },
  replayText: { color: '#FFFFFF', fontSize: 15, fontWeight: '500' },
});
