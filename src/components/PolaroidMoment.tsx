import { Image } from 'expo-image';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { MomentComposition } from './MomentComposition';

// Photo rectangles slightly overlap the inner edges. The PNG alpha masks the bleed.
const frames = [
  {
    image: require('../../assets/images/polaroids/vintage-transparent-window.png'),
    width: 505,
    height: 658,
    window: [18, 102, 456, 457],
  },
  {
    image: require('../../assets/images/polaroids/tape-transparent-window.png'),
    width: 736,
    height: 911,
    window: [61, 95, 603, 604],
  },
  {
    image: require('../../assets/images/polaroids/heart-transparent-window.png'),
    width: 515,
    height: 618,
    window: [32, 34, 449, 458],
  },
  {
    image: require('../../assets/images/polaroids/torn-paper.png'),
    width: 429,
    height: 587,
    window: [34, 75, 361, 450],
  },
  {
    image: require('../../assets/images/polaroids/corner-tape.png'),
    width: 591,
    height: 702,
    window: [132, 146, 337, 350],
  },
  {
    image: require('../../assets/images/polaroids/double-heart.png'),
    width: 491,
    height: 672,
    window: [42, 40, 407, 491],
  },
  {
    image: require('../../assets/images/polaroids/star-stack.png'),
    width: 437,
    height: 632,
    window: [97, 83, 301, 472],
  },
] as const;

export function PolaroidMoment({
  momentId,
  ...composition
}: ComponentProps<typeof MomentComposition> & { momentId: string }) {
  const frame = frameForMoment(momentId);
  const [left, top, width, height] = frame.window;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={[
          styles.photoWindow,
          {
            left: `${(left / frame.width) * 100}%`,
            top: `${(top / frame.height) * 100}%`,
            width: `${(width / frame.width) * 100}%`,
            height: `${(height / frame.height) * 100}%`,
          },
        ]}
      >
        <MomentComposition {...composition} />
      </View>
      <Image
        source={frame.image}
        contentFit="fill"
        transition={0}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  photoWindow: { position: 'absolute', overflow: 'hidden', backgroundColor: '#2B2533' },
});

function frameForMoment(momentId: string) {
  // Both participants get the same assignment without an extra database write.
  let hash = 2166136261;
  for (const character of momentId) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return frames[(hash >>> 0) % frames.length] ?? frames[0];
}

export function getPolaroidAspectRatio(momentId: string) {
  const frame = frameForMoment(momentId);
  return frame.width / frame.height;
}
