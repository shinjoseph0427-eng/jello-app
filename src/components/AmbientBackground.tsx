import { StyleSheet, View } from 'react-native';
import { AppTheme } from '@/theme/AppTheme';
import { LightMesh } from './LightMesh';

/** The shared app background: paper base with the native light mesh gradient on top. */
export function AmbientBackground() {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.base]}>
    <LightMesh />
  </View>;
}

const styles = StyleSheet.create({
  base: { backgroundColor: AppTheme.ambient },
});
