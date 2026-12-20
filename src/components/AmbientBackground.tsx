import { StyleSheet, View } from 'react-native';
import { AppTheme } from '@/theme/AppTheme';

export function AmbientBackground() {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.base]} />;
}

const styles = StyleSheet.create({
  base: { backgroundColor: AppTheme.ambient },
});
