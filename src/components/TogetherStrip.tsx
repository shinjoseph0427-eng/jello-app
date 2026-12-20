import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FriendAvatarCircle } from '@/components/FriendAvatarCircle';
import { listTogetherSessions } from '@/features/clips/api';
import { togetherStatus, togetherStatusLabel, togetherTitle } from '@/features/clips/together';
import { colors } from '@/theme/tokens';

/** Recent Together and Same Moment sessions, newest first, at the top of Moments. */
export function TogetherStrip({ userId }: { userId: string | undefined }) {
  const { data: sessions = [], dataUpdatedAt } = useQuery({
    queryKey: ['together', 'list', userId],
    queryFn: () => listTogetherSessions({ limit: 20 }),
    enabled: Boolean(userId),
    staleTime: 15_000,
    refetchInterval: 30 * 60_000,
  });
  const [mountedAt] = useState(() => Date.now());
  if (!sessions.length) return null;
  const now = dataUpdatedAt || mountedAt;
  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" style={styles.heading}>Together</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {sessions.map((session) => {
          const status = togetherStatus(session, userId, now);
          const cover = session.contributions.find((item) => item.poster_url)?.poster_url;
          const others = session.participants.filter((person) => person.user_id !== userId);
          const title = togetherTitle(session, userId);
          return (
            <Pressable key={session.id} accessibilityRole="button"
              accessibilityLabel={`${title}, ${session.kind === 'same_moment' ? 'Same Moment' : 'Together'}, ${togetherStatusLabel[status]}`}
              onPress={() => router.push({ pathname: '/together/[id]', params: { id: session.id } })}
              style={[styles.card, status === 'your_turn' && styles.cardTurn]}>
              {cover ? <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" /> : (
                <View style={styles.avatars}>
                  {others.slice(0, 2).map((person) => (
                    <FriendAvatarCircle key={person.user_id} name={person.display_name} avatarPath={person.avatar_path} personId={person.user_id} size={34} />
                  ))}
                </View>
              )}
              <View style={styles.scrim} />
              <View style={styles.copy}>
                <Text numberOfLines={1} style={styles.title}>{title}</Text>
                <Text numberOfLines={1} style={[styles.status, status === 'your_turn' && styles.statusTurn]}>
                  {session.kind === 'same_moment' ? '⏱ ' : ''}{togetherStatusLabel[status]}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10, paddingBottom: 18 },
  heading: { color: colors.text, fontSize: 17, fontWeight: '700', paddingHorizontal: 16 },
  row: { gap: 10, paddingHorizontal: 16 },
  card: { width: 112, height: 150, borderRadius: 18, overflow: 'hidden', backgroundColor: '#2A2A2C', justifyContent: 'flex-end', borderCurve: 'continuous' },
  cardTurn: { borderWidth: 2, borderColor: colors.text },
  avatars: { ...StyleSheet.absoluteFill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: -8 },
  scrim: { ...StyleSheet.absoluteFill, experimental_backgroundImage: 'linear-gradient(to top, rgba(0,0,0,0.75), rgba(0,0,0,0) 60%)' },
  copy: { padding: 9, gap: 2 },
  title: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  status: { color: '#FFFFFFD0', fontSize: 12, fontWeight: '600' },
  statusTurn: { color: '#FFFFFF', fontWeight: '800' },
});
