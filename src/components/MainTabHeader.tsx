import { router } from 'expo-router';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GlassCapsule } from '@/components/GlassCapsule';
import { useAuth } from '@/features/auth/AuthProvider';
import { getAvatarUrl } from '@/features/jello/api';
import { colors, roundedLabelFont, space } from '@/theme/tokens';
import { AppTheme } from '@/theme/AppTheme';

export function MainTabHeader({ title, action }: { title: string; action?: ReactNode }) {
  return <View style={styles.row}>
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    {action && <View style={styles.actions}>{action}</View>}
  </View>;
}

export const tabActionSize = 44;

export function FloatingProfileCircle({ leading, top }: { leading?: ReactNode; top?: number } = {}) {
  return <View pointerEvents="box-none" style={[styles.floating, top === undefined ? null : { top }]}>
    {leading}
    <ProfileCircle size={tabActionSize} />
  </View>;
}

export function ProfileCircle({ size }: { size?: number } = {}) {
  const { profile } = useAuth();
  const path = profile?.avatar_path;
  const { data: avatar } = useQuery({
    queryKey: ['profile-avatar', profile?.id, path],
    queryFn: () => path ? getAvatarUrl(path) : null,
    enabled: Boolean(path),
  });
  return <Pressable accessibilityRole="button" accessibilityLabel="Open profile"
      onPress={() => router.push('/profile')} style={[styles.target, size ? { width: size, height: size } : undefined]}>
      {/* One shape: a clear-glass circle. A photo, when there is one, fills it edge to edge. */}
      <View style={[styles.avatar, size ? { width: size, height: size, borderRadius: size / 2 } : undefined]}>
        {avatar ? <Image source={avatar} style={StyleSheet.absoluteFill} contentFit="cover" />
          : <>
            <GlassCapsule clear />
            <Text style={styles.initial}>{profile?.display_name?.trim()[0]?.toUpperCase() || 'J'}</Text>
          </>}
      </View>
    </Pressable>;
}

const styles = StyleSheet.create({
  row: { minHeight: 52, paddingHorizontal: 60, alignItems: 'center', justifyContent: 'center' },
  title: { ...AppTheme.typography.pageTitle, color: colors.text, textAlign: 'center' },
  actions: { position: 'absolute', left: 0 },
  floating: { position: 'absolute', right: space.md, top: 12, zIndex: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  target: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: AppTheme.avatarSize.header, height: AppTheme.avatarSize.header, borderRadius: AppTheme.avatarSize.header / 2, overflow: 'hidden', backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  // White with a soft shadow reads on both the camera and the light screens behind clear glass.
  initial: { color: '#FFFFFF', fontSize: 17, fontFamily: roundedLabelFont, textShadowColor: '#00000059', textShadowRadius: 4 },
});
