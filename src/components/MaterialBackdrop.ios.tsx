import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { StyleSheet, View, type ViewProps } from 'react-native';
import { AppTheme } from '@/theme/AppTheme';

const module = requireOptionalNativeModule<{ supportsMaterial?: () => boolean }>('JelloMesh');
const NativeMaterial = module?.supportsMaterial?.()
  ? requireNativeView<ViewProps>('JelloMesh', 'JelloMaterialView')
  : null;

export function MaterialBackdrop() {
  return <View pointerEvents="none" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
    {NativeMaterial
      ? <NativeMaterial style={StyleSheet.absoluteFill} />
      : <View style={[StyleSheet.absoluteFill, { backgroundColor: AppTheme.materialFallback }]} />}
  </View>;
}
