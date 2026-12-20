import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { MomentLayout } from '@/features/jello/api';
import { MomentImage } from './MomentImage';
import { isInsetMoment, momentInsetScale } from '@/theme/widgetFrame';

const inset = `${(1 - momentInsetScale) * 50}%` as const;
const insetSize = `${momentInsetScale * 100}%` as const;

type Photo = { uri?: string | null; path?: string | null };

export function MomentComposition({ first, second, layout, reserveSecond = false, secondPreview }: {
  first: Photo;
  second?: Photo;
  layout: MomentLayout;
  reserveSecond?: boolean;
  secondPreview?: ReactNode;
}) {
  const firstUri = first.uri;
  const secondUri = second?.uri;
  const secondKey = second?.path || secondUri;
  const [readySecond, setReadySecond] = useState(() => firstUri ? secondKey : null);
  const split = Boolean(firstUri && (reserveSecond || (secondUri && readySecond === secondKey)));
  const progress = useSharedValue(split ? 1 : 0);
  const vertical = layout === 'top' || layout === 'bottom';
  const reversed = layout === 'right' || layout === 'bottom';

  useEffect(() => {
    const timing = {
      duration: 420,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    };
    progress.set(withTiming(split ? 1 : 0, timing));
  }, [progress, split]);

  const primaryStyle = useAnimatedStyle(() => {
    const size = `${100 - progress.value * 50}%` as const;
    return vertical
      ? { height: size, width: '100%', top: reversed ? undefined : 0, bottom: reversed ? 0 : undefined }
      : { width: size, height: '100%', left: reversed ? undefined : 0, right: reversed ? 0 : undefined };
  });
  const secondaryStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const secondFrame = [
    styles.photo,
    vertical ? styles.verticalSecond : styles.horizontalSecond,
    vertical ? (reversed ? styles.top : styles.bottom) : (reversed ? styles.left : styles.right),
  ];
  const singleUri = firstUri || secondUri;

  if (firstUri && isInsetMoment(layout)) {
    return <View pointerEvents={secondPreview ? 'box-none' : 'none'} style={StyleSheet.absoluteFill}>
      {secondUri
        ? <MomentImage uri={secondUri} path={second?.path || secondUri} style={StyleSheet.absoluteFill} contentFit="cover" />
        : secondPreview}
      <View pointerEvents="none" style={[styles.inset, { borderRadius: layout === 'circle' ? 999 : '19%' }]}>
        <MomentImage uri={firstUri} path={first.path || firstUri} style={StyleSheet.absoluteFill} contentFit="cover" />
      </View>
    </View>;
  }

  // A single full-screen photo is shown whole (aspect-fit) over a blurred copy of itself,
  // so Moments shows exactly what was captured instead of cropping it to the frame.
  if (layout === 'full' && singleUri && !(firstUri && secondUri)) {
    const path = (firstUri ? first.path : second?.path) || singleUri;
    return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <MomentImage uri={singleUri} path={path} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={24} />
      <MomentImage uri={singleUri} path={path} style={StyleSheet.absoluteFill} contentFit="contain" />
    </View>;
  }

  return <View pointerEvents={secondPreview ? 'box-none' : 'none'} style={StyleSheet.absoluteFill}>
    {singleUri && <Animated.View style={[styles.photo, primaryStyle]}>
      <MomentImage uri={singleUri} path={(firstUri ? first.path : second?.path) || singleUri}
        style={StyleSheet.absoluteFill} contentFit="cover" />
    </Animated.View>}
    {firstUri && secondUri && <Animated.View style={[secondFrame, secondaryStyle]}>
      <MomentImage uri={secondUri} path={second?.path || secondUri} style={StyleSheet.absoluteFill}
        contentFit="cover" onLoad={() => setReadySecond(secondKey)} />
    </Animated.View>}
    {firstUri && !secondUri && reserveSecond && <View style={secondFrame}>{secondPreview}</View>}
  </View>;
}

const styles = StyleSheet.create({
  inset: {
    position: 'absolute', top: inset, left: inset, width: insetSize, height: insetSize,
    overflow: 'hidden', backgroundColor: '#19191D',
  },
  photo: { position: 'absolute', overflow: 'hidden' },
  verticalSecond: { width: '100%', height: '50%' },
  horizontalSecond: { width: '50%', height: '100%' },
  top: { top: 0 },
  bottom: { bottom: 0 },
  left: { left: 0 },
  right: { right: 0 },
});
