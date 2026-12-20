import { useMemo, useState } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

// Matches the native patch in scripts/patch-ios-camera.cjs: the CameraView zoom prop (0...1)
// maps to 10^zoom, clamped natively to min(device max, 10x). The captured photo uses the same
// device zoom, so it matches the preview.
export const MAX_ZOOM = 10;

const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(1, value));

export function formatZoom(factor: number) {
  return `${factor < 9.95 ? factor.toFixed(1) : Math.round(factor)}x`;
}

export function useCameraZoom(enabled: boolean) {
  const reduceMotion = useReducedMotion();
  const [factor, setFactor] = useState(1);
  // Shared values keep the gesture object stable while pinching; recreating it mid-gesture can cancel it.
  const currentFactor = useSharedValue(1);
  const startFactor = useSharedValue(1);
  const labelOpacity = useSharedValue(0);

  const pinch = useMemo(() => Gesture.Pinch()
    .enabled(enabled)
    .runOnJS(true)
    .onStart(() => {
      startFactor.set(currentFactor.get());
    })
    .onUpdate((event) => {
      // Multiplying by the gesture scale keeps zoom proportional to finger spread.
      const next = clampZoom(startFactor.get() * event.scale);
      currentFactor.set(next);
      setFactor(next);
      labelOpacity.set(1);
    })
    .onFinalize(() => {
      labelOpacity.set(withDelay(1000, withTiming(0, { duration: reduceMotion ? 0 : 280 })));
    }), [currentFactor, enabled, labelOpacity, reduceMotion, startFactor]);

  const labelStyle = useAnimatedStyle(() => ({ opacity: labelOpacity.get() }));

  return {
    factor,
    /** Value for CameraView's `zoom` prop. */
    zoom: Math.log10(factor),
    label: formatZoom(factor),
    pinch,
    labelStyle,
    /** Jump to a preset (the 1x / 2x / 3x buttons). */
    setZoomFactor: (value: number) => {
      const next = clampZoom(value);
      currentFactor.set(next);
      setFactor(next);
    },
    resetZoom: () => {
      currentFactor.set(1);
      setFactor(1);
      labelOpacity.set(0);
    },
  };
}
