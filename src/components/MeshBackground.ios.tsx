import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { StyleSheet, View, type ViewProps } from 'react-native';

const module = requireOptionalNativeModule('JelloMesh');
const NativeMesh = module ? requireNativeView<ViewProps>('JelloMesh', 'JelloMeshView') : null;

export function MeshBackground() {
  if (!NativeMesh) return null;
  return <View pointerEvents="none" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
    <NativeMesh style={StyleSheet.absoluteFill} />
  </View>;
}
