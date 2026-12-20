import { StyleSheet, Text, View } from 'react-native';
import { colors, space } from '@/theme/tokens';
import { AppTheme } from '@/theme/AppTheme';

export function SectionHeader({ title, detail }: { title: string; detail?: string }) {
  return <View style={styles.row}>
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    {detail ? <Text style={styles.detail}>{detail}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: space.lg, gap: space.xs },
  title: { ...AppTheme.typography.pageTitle, color: colors.text, flexShrink: 1 },
  detail: { ...AppTheme.typography.caption, color: colors.secondary },
});
