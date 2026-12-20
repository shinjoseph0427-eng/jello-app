import type { PropsWithChildren, ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppTheme } from '@/theme/AppTheme';
import { AmbientBackground } from './AmbientBackground';

export function Screen({ children, style, ambient = true, background }: PropsWithChildren<{ style?: ViewStyle; ambient?: boolean | 'mesh' | 'light-paper'; background?: ReactNode }>) {
  return <View style={[styles.safe, style]}>
    {background ?? (ambient && <AmbientBackground />)}
    <SafeAreaView style={styles.body}><View style={styles.body}>{children}</View></SafeAreaView>
  </View>;
}
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: AppTheme.ambient }, body: { flex: 1 } });
