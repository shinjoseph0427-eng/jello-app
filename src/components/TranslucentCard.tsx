import { StyleSheet, View, type ViewProps } from 'react-native';
import { AppTheme } from '@/theme/AppTheme';
import { MaterialBackdrop } from './MaterialBackdrop';

export function TranslucentCard({ style, children, ...props }: ViewProps) {
  return <View {...props} style={[style, styles.card]}>
    <MaterialBackdrop />
    {children}
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: 'transparent', borderRadius: AppTheme.cardRadius, borderCurve: 'continuous', overflow: 'hidden' },
});
