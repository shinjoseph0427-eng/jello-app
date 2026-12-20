import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { StyleSheet, View, type ViewProps } from 'react-native';

const module = requireOptionalNativeModule<{ supportsFriendMesh?: () => boolean }>('JelloMesh');
const NativeMesh = module?.supportsFriendMesh?.()
  ? requireNativeView<ViewProps & { hue: number }>('JelloMesh', 'JelloFriendMeshView')
  : null;

export function FriendMeshBackdrop({ hue }: { hue: number }) {
  return <View pointerEvents="none" accessibilityElementsHidden
    style={[StyleSheet.absoluteFill, { backgroundColor: `hsl(${hue * 360}, 30%, 26%)` }]}>
    {NativeMesh && <NativeMesh style={StyleSheet.absoluteFill} hue={hue} />}
  </View>;
}
