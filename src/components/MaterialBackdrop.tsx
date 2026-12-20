import { StyleSheet, View } from 'react-native';
import { AppTheme } from '@/theme/AppTheme';

export function MaterialBackdrop() {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: AppTheme.materialFallback }]} />;
}
