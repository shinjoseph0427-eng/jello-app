import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { Platform } from 'react-native';
import type { ComponentProps } from 'react';
import { AppTheme } from '@/theme/AppTheme';

export function FloatingTabBar(props: ComponentProps<typeof NativeTabs>) {
  const iOSGlass = Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26;
  return <NativeTabs tintColor={AppTheme.navigationTint}
    backgroundColor={iOSGlass ? undefined : '#19171DBD'}
    blurEffect={iOSGlass ? undefined : 'systemThinMaterialDark'}
    {...props} />;
}
