import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoContentFit, type VideoPlayer } from 'expo-video';
import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { imageSource, videoSource } from '@/lib/media';

// expo-video players are native objects; setting a property is the documented way to control them.
const setPlayerMuted = (player: VideoPlayer, value: boolean) => { player.muted = value; };

/** A looping 3-second clip. Shows its poster underneath until the first frame is ready. */
export function ClipPlayer({ uri, poster, posterPath, muted = false, playing = true, contentFit = 'contain', style }: {
  uri: string;
  poster?: string;
  /** Storage path of the poster: a stable cache key even when the signed URL changes. */
  posterPath?: string;
  muted?: boolean;
  playing?: boolean;
  contentFit?: VideoContentFit;
  style?: StyleProp<ViewStyle>;
}) {
  const player = useVideoPlayer(videoSource(uri), (instance) => {
    instance.loop = true;
    instance.muted = muted;
  });
  useEffect(() => {
    setPlayerMuted(player, muted);
  }, [muted, player]);
  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [playing, player]);
  return (
    <View style={[styles.wrap, style]}>
      {poster ? <Image source={imageSource(poster, posterPath)} cachePolicy="memory-disk" style={StyleSheet.absoluteFill} contentFit={contentFit === 'fill' ? 'fill' : contentFit} /> : null}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit={contentFit} nativeControls={false} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', backgroundColor: '#000000' },
});
