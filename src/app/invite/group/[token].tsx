import * as Haptics from 'expo-haptics';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { InvitePaper } from '@/components/InvitePaper';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { acceptGroupInvite, getGroupInvite, type GroupInvite } from '@/features/groups/api';
import { groupsQuery } from '@/features/groups/queries';
import { colors, paperActionSurface, paperActionText, paperHeadingFont, radius, space } from '@/theme/tokens';

export default function GroupInviteScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { session, loading } = useAuth();
  const queryClient = useQueryClient();
  const [invite, setInvite] = useState<GroupInvite | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!session || !token) return;
    getGroupInvite(token)
      .then((value) => { setInvite(value); setUnavailable(!value); })
      .catch(() => setUnavailable(true));
  }, [session, token]);

  const openGroup = (groupId: string) => router.replace({ pathname: '/(tabs)/moments', params: { group: groupId } });
  const accept = async () => {
    setBusy(true);
    try {
      const groupId = await acceptGroupInvite(token);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: groupsQuery(session?.user.id).queryKey });
      openGroup(groupId);
    } catch {
      setUnavailable(true);
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (loading || (session && !invite && !unavailable)) body = <ActivityIndicator color={colors.apricot} />;
  else if (!session) body = (
    <>
      <Text style={styles.title}>You’re invited to a group</Text>
      <Text style={styles.copy}>Sign in to see which private Jello group this is.</Text>
      <Pressable onPress={() => router.push({ pathname: '/auth/welcome', params: { returnTo: `/invite/group/${token}` } })} style={styles.primary}>
        <Text style={styles.primaryText}>Continue to sign in</Text>
      </Pressable>
    </>
  );
  else if (unavailable || !invite) body = (
    <>
      <Text style={styles.title}>This invite is unavailable</Text>
      <Text style={styles.copy}>It may have expired, or the group may be full. Ask for a new link.</Text>
      <Pressable onPress={() => router.replace('/(tabs)/moments')} style={styles.secondary}>
        <Text style={styles.secondaryText}>Open Thread</Text>
      </Pressable>
    </>
  );
  else body = (
    <>
      <Text style={styles.title}>{invite.group_name}</Text>
      <Text style={styles.copy}>
        {invite.inviter_name} invited you · {invite.member_count} {invite.member_count === 1 ? 'member' : 'members'}
        {'\n'}Only group members see the photos shared here.
      </Text>
      {invite.already_member ? (
        <Pressable onPress={() => openGroup(invite.group_id)} style={styles.primary}>
          <Text style={styles.primaryText}>Open group</Text>
        </Pressable>
      ) : (
        <Pressable disabled={busy} onPress={() => void accept()} style={[styles.primary, busy && styles.disabled]}>
          <Text style={styles.primaryText}>{busy ? 'Joining…' : 'Join group'}</Text>
        </Pressable>
      )}
      <Pressable onPress={() => router.replace('/(tabs)')} style={styles.secondary}>
        <Text style={styles.secondaryText}>Not now</Text>
      </Pressable>
    </>
  );

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.center}>
        <InvitePaper>{body}</InvitePaper>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  title: { color: colors.text, fontFamily: paperHeadingFont, fontSize: 30, fontWeight: '700', textAlign: 'center' },
  copy: { color: colors.secondary, fontSize: 16, lineHeight: 23, textAlign: 'center', maxWidth: 330, marginTop: 12, marginBottom: 28 },
  primary: { width: '100%', minHeight: 56, borderRadius: radius.pill, ...paperActionSurface, alignItems: 'center', justifyContent: 'center' },
  primaryText: { ...paperActionText, color: '#FFFFFF', fontSize: 17 },
  secondary: { minHeight: 50, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  secondaryText: { color: colors.secondary, fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.55 },
});
