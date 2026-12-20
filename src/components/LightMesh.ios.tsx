import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { StyleSheet, View, type ViewProps } from 'react-native';

type MeshModule = { supportsLightMesh?: () => boolean };
const meshModule = requireOptionalNativeModule<MeshModule>('JelloMesh');
// Older builds ship JelloMesh without the light view; they keep the flat paper background.
const NativeLightMesh = meshModule?.supportsLightMesh?.() ? requireNativeView<ViewProps>('JelloMesh', 'JelloLightMeshView') : null;

export const lightMeshAvailable = Boolean(NativeLightMesh);

export function LightMesh() {
  if (!NativeLightMesh) return null;
  return <View pointerEvents="none" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
    <NativeLightMesh style={StyleSheet.absoluteFill} />
  </View>;
}
