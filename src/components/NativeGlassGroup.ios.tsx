import { GlassContainer, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { PropsWithChildren } from 'react';

const liquidGlassAvailable = isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

export function NativeGlassGroup({ children, spacing = 10 }: PropsWithChildren<{ spacing?: number }>) {
  return liquidGlassAvailable ? <GlassContainer spacing={spacing}>{children}</GlassContainer> : children;
}
