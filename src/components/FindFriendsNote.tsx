import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text } from 'react-native';
import { paperHeadingFont } from '@/theme/tokens';

const ICON = require('../../assets/images/find-friends/icon.png');
const TITLE = require('../../assets/images/find-friends/title.png');
const BOX = require('../../assets/images/find-friends/box.png'); // hand-drawn wavy box, white @ 15%

// `artwork` swaps the plain text label for the hand-drawn "Find your friends" lettering
// (white on transparent, meant for dark backgrounds such as the empty Moments journal).
export function FindFriendsNote({ onPress, artwork = false }: { onPress: () => void; artwork?: boolean }) {
  if (artwork) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Find your friends"
        onPress={onPress}
        style={({ pressed }) => [styles.artwork, pressed && styles.pressed]}
      >
        <Image source={BOX} style={StyleSheet.absoluteFill} contentFit="fill" />
        <Image source={ICON} style={styles.icon} contentFit="contain" />
        <Image source={TITLE} style={styles.titleArt} contentFit="contain" />
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.note, pressed && styles.pressed]}
    >
      <Text style={styles.title}>Find friends</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  note: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 208,
    minHeight: 84,
    paddingHorizontal: 30,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: '#FFFFFF', fontSize: 25, fontFamily: paperHeadingFont, fontWeight: '700', textAlign: 'center' },
  artwork: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 300,
    aspectRatio: 900 / 444, // keep the hand-drawn box undistorted
    marginTop: 12,
    paddingHorizontal: 34,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  icon: { width: 52, height: 50 },
  titleArt: { width: '100%', aspectRatio: 900 / 178 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
});
