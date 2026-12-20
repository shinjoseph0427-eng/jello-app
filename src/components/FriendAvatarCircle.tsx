import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { getAvatarUrl } from '@/features/jello/api';
import { colors } from '@/theme/tokens';

// Avatar photo, or the first initial when there is none. Same query key as the Friends list,
// so signed avatar URLs are shared from the cache.
export function FriendAvatarCircle({ name, avatarPath, size = 40, personId }: { name: string; avatarPath: string | null; size?: number; personId?: string }) {
  const { data: uri } = useQuery({
    queryKey: ['friend-avatar', personId ?? name, avatarPath],
    queryFn: () => (avatarPath ? getAvatarUrl(avatarPath) : null),
    enabled: Boolean(avatarPath),
  });
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]}>
      {uri ? <Image source={uri} style={StyleSheet.absoluteFill} contentFit="cover" />
        : <Text style={[styles.initial, { fontSize: size * 0.42 }]}>{name.trim()[0]?.toUpperCase() || '?'}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { overflow: 'hidden', backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  initial: { color: colors.text, fontWeight: '800' },
});
