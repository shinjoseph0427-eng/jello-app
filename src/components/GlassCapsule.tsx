import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Platform, StyleSheet, View } from 'react-native';
import { AppTheme } from '@/theme/AppTheme';

// Apple Liquid Glass on iOS 26+, a frosted translucent capsule everywhere else.
const liquidGlass = Platform.OS === 'ios' && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

// clear: the most transparent glass (no frost), for controls that sit over photos or video.
export function GlassCapsule({ tintColor, interactive = false, clear = false }: { tintColor?: string; interactive?: boolean; clear?: boolean }) {
  if (liquidGlass)
    return (
      <View pointerEvents="none" accessibilityElementsHidden style={styles.layer}>
        <GlassView glassEffectStyle={clear ? 'clear' : 'regular'} tintColor={tintColor} isInteractive={interactive} style={styles.fill} />
      </View>
    );
  return (
    <View pointerEvents="none" accessibilityElementsHidden style={styles.layer}>
      <View style={[styles.fill, styles.frost, clear && styles.clear, tintColor ? { backgroundColor: tintColor, borderColor: '#FFFFFF26' } : undefined]} />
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
