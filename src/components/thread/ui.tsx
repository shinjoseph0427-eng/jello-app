import { SymbolView } from 'expo-symbols';
import type { PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, space, tertiaryText, type } from '@/theme/tokens';

// Shared building blocks for the Jello Thread journal: quiet, typographic, monochrome.

export function Eyebrow({ children }: PropsWithChildren) {
  return <Text style={styles.eyebrow}>{children}</Text>;
}

export function EditorialTitle({ children, size = 'display' }: PropsWithChildren<{ size?: 'display' | 'title' }>) {
  return <Text accessibilityRole="header" style={[styles.title, size === 'title' && styles.titleSmall]}>{children}</Text>;
}

export function Body({ children, muted }: PropsWithChildren<{ muted?: boolean }>) {
  return <Text style={[styles.body, muted && styles.muted]}>{children}</Text>;
}

export function Rule({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.rule, style]} />;
}

export function SectionHeading({ title, trailing }: { title: string; trailing?: ReactNode }) {
  return (
    <View style={styles.sectionHeading}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      {trailing}
    </View>
  );
}

export function PrimaryButton({ label, onPress, busy, disabled, icon }: {
  label: string; onPress: () => void; busy?: boolean; disabled?: boolean; icon?: 'camera' | 'arrow.right' | 'square.and.arrow.up' | 'square.and.arrow.down';
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [styles.primary, (disabled || busy) && styles.disabled, pressed && styles.pressed]}>
      {busy ? <ActivityIndicator color="#FFFFFF" /> : <>
        <Text style={styles.primaryText}>{label}</Text>
        {icon && <SymbolView name={icon} tintColor="#FFFFFF" size={17} />}
      </>}
    </Pressable>
  );
}

export function QuietButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [styles.quiet, disabled && styles.disabled, pressed && styles.pressed]}>
      <Text style={styles.quietText}>{label}</Text>
    </Pressable>
  );
}

/** Thin monochrome progress line. */
export function ThreadProgress({ value, total }: { value: number; total: number }) {
  const ratio = total > 0 ? Math.min(1, value / total) : 0;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: value }} style={styles.track}>
      <View style={[styles.fill, { width: `${ratio * 100}%` }]} />
    </View>
  );
}

/** Large "4 of 5" count. */
export function ThreadCount({ value, total }: { value: number; total: number }) {
  return (
    <View accessible accessibilityLabel={`${value} of ${total} moments`} style={styles.countRow}>
      <Text style={styles.count}>{value}</Text>
      <Text style={styles.countOf}>of {total}</Text>
    </View>
  );
}

/** Neutral placeholder for a moment that stays hidden until the reveal. */
export function LockedSlot({ width, filled }: { width: number; filled?: boolean }) {
  return (
    <View accessible accessibilityLabel={filled ? 'Hidden moment' : 'Open spot'} style={[styles.slot, { width }, filled ? styles.slotFilled : styles.slotOpen]}>
      <SymbolView name={filled ? 'lock.fill' : 'plus'} tintColor={filled ? colors.secondary : tertiaryText} size={filled ? 15 : 17} />
    </View>
  );
}

export function ScreenHeader({ title, onBack, icon = 'chevron.left', trailing }: { title?: string; onBack: () => void; icon?: 'chevron.left' | 'xmark'; trailing?: ReactNode }) {
  return (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={icon === 'xmark' ? 'Close' : 'Back'} onPress={onBack} hitSlop={8} style={styles.headerButton}>
        <SymbolView name={icon} tintColor={colors.text} size={icon === 'xmark' ? 17 : 19} />
      </Pressable>
      {title ? <Text style={styles.headerTitle}>{title}</Text> : <View />}
      <View style={styles.headerButton}>{trailing}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { ...type.eyebrow, color: colors.secondary },
  title: { ...type.display, color: colors.text },
  titleSmall: { ...type.title },
  body: { ...type.body, color: colors.text },
  muted: { color: colors.secondary },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline },
  sectionHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: space.sm },
  sectionTitle: { ...type.headline, color: colors.text },
  primary: { minHeight: 54, borderRadius: 27, backgroundColor: colors.text, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  primaryText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  quiet: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  quietText: { color: colors.text, fontSize: 15, fontWeight: '500', textDecorationLine: 'underline' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
  track: { height: 2, backgroundColor: colors.hairline, borderRadius: 1, overflow: 'hidden' },
  fill: { height: 2, backgroundColor: colors.text },
  countRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  count: { ...type.count, color: colors.text },
  countOf: { fontSize: 22, color: colors.secondary, fontWeight: '400' },
  slot: { aspectRatio: 9 / 16, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  slotFilled: { backgroundColor: colors.raised },
  slotOpen: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, borderStyle: 'dashed' },
  header: { height: 52, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { ...type.headline, color: colors.text },
});
