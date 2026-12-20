import { StyleSheet, View } from 'react-native';

/** Non-Apple fallback. iOS resolves GlassCapsule.ios.tsx to native SwiftUI materials. */
export function GlassCapsule({ tintColor, clear = false, radius = 999 }: {
  tintColor?: string;
  interactive?: boolean;
  clear?: boolean;
  radius?: number;
}) {
  return <View pointerEvents="none" accessibilityElementsHidden style={[
    StyleSheet.absoluteFill,
    styles.fallback,
    { borderRadius: radius },
    clear && styles.clear,
    tintColor ? { backgroundColor: tintColor } : undefined,
  ]} />;
}

const styles = StyleSheet.create({
  fallback: { backgroundColor: '#171719A6', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF38' },
  clear: { backgroundColor: '#11111238' },
});
