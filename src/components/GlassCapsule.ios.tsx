import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { StyleSheet, View } from 'react-native';
import { MaterialBackdrop } from './MaterialBackdrop';

type Props = {
  tintColor?: string;
  interactive?: boolean;
  clear?: boolean;
  radius?: number;
};

const liquidGlassAvailable = isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

/** Apple's Liquid Glass on iOS 26; native SwiftUI ultra-thin material otherwise. */
export function GlassCapsule({ tintColor, interactive = false, clear = false, radius = 999 }: Props) {
  const shape = { borderRadius: radius };
  return <View pointerEvents="none" accessibilityElementsHidden style={[styles.layer, shape]}>
    {liquidGlassAvailable
      ? <GlassView
          glassEffectStyle={clear ? 'clear' : 'regular'}
          tintColor={tintColor}
          isInteractive={interactive}
          style={[styles.fill, shape]}
        />
      : <MaterialBackdrop />}
  </View>;
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  fill: { flex: 1 },
});
