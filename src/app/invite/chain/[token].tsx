import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { acceptChainInvite, getChainInvite, type ChainInvite } from '@/features/chains/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { track } from '@/lib/analytics';

export default function ChainInviteScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { session, loading } = useAuth();
  const [invite, setInvite] = useState<ChainInvite | null>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!token) return;
    getChainInvite(token)
      .then((value) => {
        setInvite(value);
        if (value) track('chain_invitation_opened');
      })
      .catch(() => setInvite(null));
  }, [token]);
  const accept = async () => {
    setBusy(true);
    try {
      const id = await acceptChainInvite(token);
      track('chain_invitation_accepted');
      router.replace({ pathname: '/chains/[id]', params: { id } });
    } finally {
      setBusy(false);
    }
  };
  if (loading || invite === undefined)
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#171717" />
      </View>
    );
  if (!invite)
    return (
      <View style={styles.center}>
        <Text style={styles.title}>This Thread invite is unavailable.</Text>
        <Text style={styles.copy}>It may have expired or been revoked.</Text>
      </View>
    );
  return (
    <SafeAreaView style={styles.screen}>
      <AmbientBackground />
      <View style={styles.center}>
        <Text style={styles.mark}>JELLO THREAD</Text>
        <Text style={styles.title}>{invite.chain_title}</Text>
        <Text style={styles.copy}>
          You’re next.{`\n`}
          {invite.inviter_name} passed you a Thread.{`\n`}
          {invite.instruction}
        </Text>
        {!session ? (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/auth/welcome',
                params: { returnTo: `/invite/chain/${token}` },
              })
            }
            style={styles.button}
          >
            <Text style={styles.buttonText}>Continue to sign in</Text>
          </Pressable>
        ) : (
          <Pressable
            disabled={busy}
            onPress={() => void accept()}
            style={[styles.button, busy && styles.disabled]}
          >
            <Text style={styles.buttonText}>{busy ? 'Joining…' : 'Join Thread'}</Text>
          </Pressable>
        )}
        <Text style={styles.private}>
          Everyone in this Thread can watch every moment, including yours. People who join later may be people you don’t know. Sign in and join to see any clips.
        </Text>
      </View>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#4F5149' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  mark: { color: '#FFFFFFD9', fontSize: 13, fontWeight: '700', letterSpacing: 1.2 },
  title: {
    color: '#FFFFFF',
    fontSize: 38,
    lineHeight: 42,
    fontWeight: '800',
    letterSpacing: -1,
    textAlign: 'center',
    marginTop: 18,
  },
  copy: {
    color: '#FFFFFFD9',
    fontSize: 17,
    lineHeight: 25,
    textAlign: 'center',
    marginTop: 14,
    maxWidth: 380,
  },
  button: {
    height: 56,
    borderRadius: 28,
    backgroundColor: '#171717',
    paddingHorizontal: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 30,
  },
  buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  private: {
    color: '#FFFFFFC7',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    maxWidth: 300,
    marginTop: 18,
  },
  disabled: { opacity: 0.5 },
});
