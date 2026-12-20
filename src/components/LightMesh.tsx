import { StyleSheet, View } from 'react-native';

export const lightMeshAvailable = true;

type MeshVariant = 'pink' | 'orange' | 'red';

const palettes: Record<MeshVariant, readonly [string, string, string, string]> = {
  pink: ['#A75F72', '#62656C', '#714E59', '#8B8588'],
  orange: ['#B66B32', '#65676C', '#8E572F', '#817B73'],
  red: ['#A94743', '#5F6268', '#762F34', '#85787A'],
};

export function LightMesh({ variant = 'pink' }: { variant?: MeshVariant }) {
  const [accent, gray, deep, soft] = palettes[variant];
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <View style={[styles.mesh, styles.topLeft, { experimental_backgroundImage: `linear-gradient(135deg, ${accent}, ${accent}00)` }]} />
    <View style={[styles.mesh, styles.topRight, { experimental_backgroundImage: `linear-gradient(225deg, ${gray}, ${gray}00)` }]} />
    <View style={[styles.mesh, styles.bottomLeft, { experimental_backgroundImage: `linear-gradient(45deg, ${deep}, ${deep}00)` }]} />
    <View style={[styles.mesh, styles.bottomRight, { experimental_backgroundImage: `linear-gradient(315deg, ${soft}, ${soft}00)` }]} />
  </View>;
}

const styles = StyleSheet.create({
  mesh: { position: 'absolute', width: '118%', height: '72%' },
  topLeft: { left: '-38%', top: '-18%', transform: [{ rotate: '14deg' }] },
  topRight: { right: '-44%', top: '-10%', transform: [{ rotate: '-18deg' }] },
  bottomLeft: { left: '-46%', bottom: '-16%', transform: [{ rotate: '-14deg' }] },
  bottomRight: { right: '-38%', bottom: '-20%', transform: [{ rotate: '16deg' }] },
});
