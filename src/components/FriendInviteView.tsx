import * as Haptics from 'expo-haptics';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { InvitePaper } from '@/components/InvitePaper';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import type { InviteSender } from '@/features/jello/api';
import { colors, paperHeadingFont, radius, space, paperActionText, paperActionSurface } from '@/theme/tokens';

/** Shared by one-time token links (/invite/<token>) and reusable codes (/i/<code>). */
export function FriendInviteView({ inviteKey, load, accept: acceptInvite, returnTo }: {
  inviteKey: string | undefined;
  load: (key: string) => Promise<InviteSender | null>;
  accept: (key: string) => Promise<unknown>;
  returnTo: string;
}) {
  const { session, loading } = useAuth();
  const [invite, setInvite] = useState<InviteSender | null>(null);
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (!session || !inviteKey) return;
    load(inviteKey)
      .then((value) => {
        setInvite(value);
        setUnavailable(!value);
      })
      .catch(() => setUnavailable(true));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, inviteKey]);

  if (loading)
    return (
      <Screen>
        <ScrollView contentContainerStyle={styles.center}>
          <InvitePaper>
            <ActivityIndicator color={colors.apricot} />
          </InvitePaper>
        </ScrollView>
      </Screen>
    );
  if (!session)
    return (
      <Screen>
        <ScrollView contentContainerStyle={styles.center}>
          <InvitePaper>
            <Text style={styles.mark}>j.</Text>
            <Text style={styles.title}>A friend invited you</Text>
            <Text style={styles.copy}>Sign in to see who sent this private Jello invite.</Text>
            <Pressable
              onPress={() =>
                router.push({ pathname: '/auth/welcome', params: { returnTo } })
              }
              style={styles.primary}
            >
              <Text style={styles.primaryText}>Continue to sign in</Text>
            </Pressable>
          </InvitePaper>
        </ScrollView>
      </Screen>
    );
  if (unavailable)
    return (
      <Screen>
        <ScrollView contentContainerStyle={styles.center}>
          <InvitePaper>
            <Text style={styles.title}>This invite is unavailable</Text>
            <Text style={styles.copy}>
              It may have expired, been revoked, or already been accepted.
            </Text>
            <Pressable onPress={() => router.replace('/friends')} style={styles.secondary}>
              <Text style={styles.secondaryText}>Open Friends</Text>
            </Pressable>
          </InvitePaper>
        </ScrollView>
      </Screen>
    );
  if (!invite)
    return (
      <Screen>
        <ScrollView contentContainerStyle={styles.center}>
          <InvitePaper>
            <ActivityIndicator color={colors.apricot} />
          </InvitePaper>
        </ScrollView>
      </Screen>
    );

  const accept = async () => {
    setBusy(true);
    try {
      if (!inviteKey || !await acceptInvite(inviteKey)) throw new Error('Invite unavailable');
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace('/friends' as Href);
    } catch {
      setUnavailable(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.center}>
        <InvitePaper>
          <View style={styles.avatar}>
            <Text style={styles.initial}>{invite.display_name[0]?.toUpperCase()}</Text>
          </View>
          <Text style={styles.title}>{invite.display_name}</Text>
          <Text style={styles.handle}>@{invite.username}</Text>
          <Text style={styles.copy}>wants to share moments with you on jello.</Text>
          <Pressable
            disabled={busy}
            onPress={() => void accept()}
            style={[styles.primary, busy && styles.disabled]}
          >
            <Text style={styles.primaryText}>{busy ? 'Adding…' : 'Accept friend'}</Text>
          </Pressable>
          <Pressable onPress={() => router.replace('/(tabs)')} style={styles.secondary}>
            <Text style={styles.secondaryText}>Not now</Text>
          </Pressable>
        </InvitePaper>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  mark: { color: colors.text, fontSize: 62, fontWeight: '900', letterSpacing: -6, marginBottom: 24 },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 34,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  initial: { color: '#FFFFFF', fontSize: 38, fontWeight: '900' },
  title: {
    color: colors.text,
    fontFamily: paperHeadingFont,
    fontSize: 30,
    fontWeight: '700',
    textAlign: 'center',
  },
  handle: { color: colors.secondary, fontSize: 16, marginTop: 5 },
  copy: {
    color: colors.secondary,
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'center',
    maxWidth: 330,
    marginTop: 12,
    marginBottom: 28,
  },
  primary: {
    width: '100%',
    minHeight: 56,
    borderRadius: radius.pill,
    ...paperActionSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { ...paperActionText, color: '#FFFFFF', fontSize: 17 },
  secondary: {
    minHeight: 50,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  secondaryText: { color: colors.secondary, fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.55 },
});
