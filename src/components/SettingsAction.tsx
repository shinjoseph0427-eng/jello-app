import { GlassCapsule } from './GlassCapsule';
import { SymbolView } from 'expo-symbols';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '@/theme/tokens';
import { AppTheme } from '@/theme/AppTheme';

export function SettingsAction({ label, icon, onPress, disabled }: {
  label: string;
  icon?: 'chevron.left' | 'arrow.clockwise';
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      onPress={onPress} style={({ pressed }) => [styles.target, pressed && styles.pressed, disabled && styles.disabled]}>
      <GlassCapsule />
      {icon && Platform.OS === 'ios'
        ? <SymbolView name={icon} tintColor={colors.text} size={16} />
        : <Text style={styles.label}>{icon === 'chevron.left' ? '‹' : icon === 'arrow.clockwise' ? '↻' : label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: { minHeight: AppTheme.touchTarget, minWidth: AppTheme.touchTarget, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center', alignSelf: 'flex-start' },
  label: { color: colors.text, fontSize: 15, fontWeight: '500' },
  pressed: { opacity: AppTheme.pressedOpacity },
  disabled: { opacity: 0.45 },
});
