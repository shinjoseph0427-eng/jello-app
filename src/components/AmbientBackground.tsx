import { StyleSheet, View } from 'react-native';
import { usePathname } from 'expo-router';
import { AppTheme } from '@/theme/AppTheme';
import { LightMesh } from './LightMesh';

/** A stable per-screen mesh: navigation changes the palette without distracting motion. */
export function AmbientBackground() {
  const pathname = usePathname();
  const score = [...pathname].reduce((sum, character) => sum + character.charCodeAt(0), 0);
  const variants = ['pink', 'orange', 'red'] as const;
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.base]}>
    <LightMesh variant={variants[score % variants.length]} />
  </View>;
}

const styles = StyleSheet.create({
  base: { backgroundColor: AppTheme.ambient },
});
