import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

type Props = {
  text: string;
  /** Where the little arrow sits under the bubble. */
  arrow?: 'left' | 'center' | 'right';
  actionLabel?: string;
  onAction?: () => void;
  onSkip?: () => void;
  style?: StyleProp<ViewStyle>;
};

// Minimal static tooltip used by the first-moment guide.
export function CoachMark({ text, arrow = 'center', actionLabel, onAction, onSkip, style }: Props) {
  return (
    <View style={[styles.wrap, style]} pointerEvents="box-none">
      <View style={styles.bubble} accessibilityLiveRegion="polite">
        <Text style={styles.text}>{text}</Text>
        <View style={styles.actions}>
          {onSkip && <Pressable accessibilityRole="button" accessibilityLabel="Skip guide" hitSlop={10} onPress={onSkip}>
            <Text style={styles.skip}>skip</Text>
          </Pressable>}
          {actionLabel && onAction && <Pressable accessibilityRole="button" onPress={onAction}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
            <Text style={styles.actionText}>{actionLabel}</Text>
          </Pressable>}
        </View>
      </View>
      <View style={[styles.arrow, arrow === 'left' && styles.arrowLeft, arrow === 'right' && styles.arrowRight]} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 20, right: 20, zIndex: 20 },
  bubble: { backgroundColor: '#FFFFFF', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, gap: 10, boxShadow: '0 8px 24px #00000066' },
  text: { color: '#000000', fontSize: 16, fontWeight: '700', lineHeight: 21 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 },
  skip: { color: '#00000080', fontSize: 14, fontWeight: '600' },
  action: { marginLeft: 'auto', backgroundColor: '#000000', borderRadius: 999, paddingHorizontal: 14, minHeight: 32, justifyContent: 'center' },
  actionText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.75 },
  arrow: { alignSelf: 'center', width: 14, height: 14, backgroundColor: '#FFFFFF', transform: [{ rotate: '45deg' }], marginTop: -7 },
  arrowLeft: { alignSelf: 'flex-start', marginLeft: 48 },
  arrowRight: { alignSelf: 'flex-end', marginRight: 26 },
});
