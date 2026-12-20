import { StyleSheet, View } from 'react-native';

export const lightMeshAvailable = false;

// Android and web: the same soft mesh, approximated with layered radial gradients.
export function LightMesh() {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.mesh]} />;
}

const styles = StyleSheet.create({
  mesh: {
    experimental_backgroundImage: [
      'radial-gradient(circle at 12% 8%, rgba(255,255,255,0.95), rgba(255,255,255,0) 46%)',
      'radial-gradient(circle at 88% 30%, rgba(246,237,233,0.9), rgba(246,237,233,0) 48%)',
      'radial-gradient(circle at 20% 70%, rgba(244,238,229,0.9), rgba(244,238,229,0) 52%)',
      'radial-gradient(circle at 70% 4%, rgba(234,237,240,0.9), rgba(234,237,240,0) 42%)',
    ].join(', '),
  },
});
