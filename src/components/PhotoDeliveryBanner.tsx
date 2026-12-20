import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getClipOutboxFailure, getClipOutboxStatus, subscribeClipOutbox } from '@/features/clips/outbox';
import { getPhotoOutboxStatus, subscribePhotoOutbox } from '@/features/jello/photoOutbox';
import { colors, radius } from '@/theme/tokens';

export function PhotoDeliveryBanner() {
  const photoStatus = useSyncExternalStore(subscribePhotoOutbox, getPhotoOutboxStatus, getPhotoOutboxStatus);
  const clipStatus = useSyncExternalStore(subscribeClipOutbox, getClipOutboxStatus, getClipOutboxStatus);
  const clipFailure = useSyncExternalStore(subscribeClipOutbox, getClipOutboxFailure, getClipOutboxFailure);
  const insets = useSafeAreaInsets();
  const label = clipStatus === 'failed' ? clipFailure ?? 'A clip couldn’t be sent'
    : clipStatus === 'retrying' ? 'Clip will retry automatically'
      : photoStatus === 'failed' ? 'A photo could not be sent'
        : photoStatus === 'retrying' ? 'Photo will retry automatically' : null;
  if (!label) return null;
  return <View pointerEvents="none" style={[styles.wrap, { top: Math.max(insets.top, 10) + 6 }]}><View style={styles.banner}><View style={styles.indicator} /><Text accessibilityLiveRegion="polite" style={styles.title}>{label}</Text></View></View>;
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 14, right: 14, zIndex: 1000, alignItems: 'center' },
  banner: { minHeight: 38, borderRadius: radius.pill, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#252529F2', borderWidth: 1, borderColor: '#FFFFFF24' },
  indicator: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.apricot },
  title: { color: colors.text, fontSize: 13, fontWeight: '700', flexShrink: 1 },
});
