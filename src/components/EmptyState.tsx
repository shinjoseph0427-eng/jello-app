import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { StyleSheet, Text, View } from 'react-native';
import { AppTheme } from '@/theme/AppTheme';
import { colors, space } from '@/theme/tokens';

export function EmptyState({ icon, title, detail }: {
  icon: SymbolViewProps['name'];
  title: string;
  detail: string;
}) {
  return <View style={styles.content}>
    <SymbolView name={icon} size={24} tintColor={colors.secondary} accessible={false} />
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    <Text style={styles.detail}>{detail}</Text>
  </View>;
}

const styles = StyleSheet.create({
  content: { alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: space.xl, gap: space.sm },
  title: { ...AppTheme.typography.sectionTitle, color: colors.text, textAlign: 'center' },
  detail: { ...AppTheme.typography.body, color: colors.secondary, textAlign: 'center', maxWidth: 320 },
});
