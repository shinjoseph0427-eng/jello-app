import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Platform, StyleSheet, View } from 'react-native';
import { AppTheme } from '@/theme/AppTheme';

// Apple Liquid Glass on iOS 26+, a frosted translucent capsule everywhere else.
const liquidGlass = Platform.OS === 'ios' && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

// clear: the most transparent glass (no frost), for controls that sit over photos or video.
// radius: corner radius for non-capsule shapes such as cards (default: fully rounded).
export function GlassCapsule({ tintColor, interactive = false, clear = false, radius }: { tintColor?: string; interactive?: boolean; clear?: boolean; radius?: number }) {
  const shape = radius === undefined ? undefined : { borderRadius: radius };
  if (liquidGlass)
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={[styles.layer, shape]}>
        <GlassView glassEffectStyle={clear ? 'clear' : 'regular'} tintColor={tintColor} isInteractive={interactive} style={[styles.fill, shape]} />
      </View>
    );
  return (
    <View pointerEvents="none" accessibilityElementsHidden style={[styles.layer, shape]}>
      <View style={[styles.fill, shape, styles.frost, clear && styles.clear, tintColor ? { backgroundColor: tintColor, borderColor: '#FFFFFF26' } : undefined]} />
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, borderRadius: AppTheme.controlRadius, overflow: 'hidden' },
  fill: { flex: 1, borderRadius: AppTheme.controlRadius },
  clear: { backgroundColor: '#FFFFFF1F', borderColor: '#FFFFFF59', experimental_backgroundImage: 'linear-gradient(to bottom, rgba(255,255,255,0.18), rgba(255,255,255,0))' },
  frost: {
    backgroundColor: '#FFFFFFB8',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FFFFFFE6',
    experimental_backgroundImage: 'linear-gradient(to bottom, rgba(255,255,255,0.55), rgba(255,255,255,0))',
  },
});
