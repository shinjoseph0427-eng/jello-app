import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { FriendAvatarCircle } from '@/components/FriendAvatarCircle';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { track } from '@/lib/analytics';
import { startFirstJelloGuide } from '@/features/onboarding/firstJelloGuide';
import {
  listIncomingRequests, respondFriendRequest, searchPeople, sendFriendRequest, type Friend,
} from '@/features/jello/api';
import { friendsQuery } from '@/features/jello/momentsQuery';
import { personalInviteUrl } from '@/features/invites/shareInvite';
import { colors, radius, space } from '@/theme/tokens';

/** Pulls an invite token out of a pasted jello link (friend `?token=` or group `?group=`). */
function parseInviteLink(text: string): { kind: 'friend' | 'group'; token: string } | null {
  const value = text.trim();
  const match = value.match(/[?&](token|group)=([A-Za-z0-9_-]+)/) ?? value.match(/invite\/(group\/)?([A-Za-z0-9_-]+)/);
  if (!match) return null;
  const isGroup = match[1] === 'group' || match[1] === 'group/';
  return { kind: isGroup ? 'group' : 'friend', token: match[2]! };
}

// Final onboarding step: connect with friends. Nothing here asks for contacts; that is opt-in.
export default function ConnectScreen() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const queryClient = useQueryClient();
  const requests = useQuery({ queryKey: ['incoming-requests', userId], queryFn: listIncomingRequests, enabled: Boolean(userId) });
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Friend[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const [link, setLink] = useState('');

  const search = async () => {
    const value = query.trim();
    if (value.length < 2 || searching) return;
    setSearching(true);
    try {
      setResults((await searchPeople(value)).filter((person) => person.id !== userId));
    } catch {
      Alert.alert('Search unavailable', 'Check your connection and try again.');
    } finally {
      setSearching(false);
    }
  };
  const add = (person: Friend) => {
    setSent((current) => [...current, person.id]);
    void sendFriendRequest(person.id).catch((error) => {
      setSent((current) => current.filter((id) => id !== person.id));
      Alert.alert('Request not sent', error instanceof Error ? error.message : 'Try again.');
    });
  };
  const respond = (requestId: string, accept: boolean) => {
    void respondFriendRequest(requestId, accept).then(() => {
      if (accept) track('first_friend_added');
      void requests.refetch();
      void queryClient.invalidateQueries({ queryKey: friendsQuery(userId).queryKey });
    }).catch((error) => Alert.alert('Could not update request', error instanceof Error ? error.message : 'Try again.'));
  };
  const shareLink = async () => {
    try {
      await Share.share({ message: `get on jello w me 👀 live it, share it, rewind it. tap to add me: ${await personalInviteUrl()}` });
      track('invite_shared', { source: 'onboarding_connect' });
    } catch (error) {
      Alert.alert('Invite unavailable', error instanceof Error ? error.message : 'Try again.');
    }
  };
  const openLink = () => {
    const parsed = parseInviteLink(link);
    if (!parsed) { Alert.alert('That doesn’t look like a jello invite link.'); return; }
    router.push(parsed.kind === 'group'
      ? { pathname: '/invite/group/[token]', params: { token: parsed.token } }
      : { pathname: '/invite/[token]', params: { token: parsed.token } });
  };
  const next = async () => {
    if (userId) await startFirstJelloGuide(userId);
    track('onboarding_completed');
    router.replace('/(tabs)');
  };

  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>Find your people</Text>
        <Text style={styles.subtitle}>jello is better with friends. Add a few now or skip and look around.</Text>

        {(requests.data?.length ?? 0) > 0 && (
          <View style={styles.section}>
            <Text style={styles.label}>Requests</Text>
            {requests.data!.map((request) => (
              <View key={request.request_id} style={styles.row}>
                <FriendAvatarCircle name={request.display_name} avatarPath={request.avatar_path} personId={request.sender_id} size={40} />
                <View style={styles.flex}>
                  <Text numberOfLines={1} style={styles.name}>{request.display_name}</Text>
                  <Text numberOfLines={1} style={styles.muted}>@{request.username}</Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => respond(request.request_id, false)} hitSlop={8} style={styles.textButton}>
                  <Text style={styles.muted}>Decline</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => respond(request.request_id, true)} style={styles.pill}>
                  <Text style={styles.pillText}>Accept</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.label}>Search by username</Text>
          <View style={styles.field}>
            <TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => void search()} placeholder="Name or @username"
              keyboardAppearance="dark"
              placeholderTextColor={colors.secondary} autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={styles.input} />
            {searching ? <ActivityIndicator color={colors.text} /> : (
              <Pressable accessibilityRole="button" onPress={() => void search()} hitSlop={8}><Text style={styles.action}>Search</Text></Pressable>
            )}
          </View>
          {results?.length === 0 && <Text style={styles.muted}>No one found. Try sharing your invite link instead.</Text>}
          {results?.map((person) => {
            const requested = sent.includes(person.id);
            return (
              <View key={person.id} style={styles.row}>
                <FriendAvatarCircle name={person.display_name} avatarPath={person.avatar_path} personId={person.id} size={40} />
                <View style={styles.flex}>
                  <Text numberOfLines={1} style={styles.name}>{person.display_name}</Text>
                  <Text numberOfLines={1} style={styles.muted}>@{person.username}</Text>
                </View>
                <Pressable accessibilityRole="button" disabled={requested} onPress={() => add(person)} style={[styles.pill, requested && styles.pillDone]}>
                  <Text style={[styles.pillText, requested && styles.pillTextDone]}>{requested ? 'Requested' : 'Add'}</Text>
                </Pressable>
              </View>
            );
          })}
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>Got an invite link?</Text>
          <View style={styles.field}>
            <TextInput value={link} onChangeText={setLink} onSubmitEditing={openLink} placeholder="Paste it here"
              keyboardAppearance="dark"
              placeholderTextColor={colors.secondary} autoCapitalize="none" autoCorrect={false} style={styles.input} />
            <Pressable accessibilityRole="button" disabled={!link.trim()} onPress={openLink} hitSlop={8}>
              <Text style={[styles.action, !link.trim() && styles.dim]}>Join</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.buttons}>
          <Pressable accessibilityRole="button" onPress={() => void shareLink()} style={styles.option}>
            <Text style={styles.optionText}>Share my invite link</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push('/chains/new')} style={styles.option}>
            <Text style={styles.optionText}>Create a group</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push('/onboarding/invite')} style={styles.option}>
            <Text style={styles.optionText}>Invite from contacts</Text>
          </Pressable>
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Pressable accessibilityRole="button" onPress={() => void next()} style={styles.primary}>
          <GlassCapsule interactive tintColor={INK_GLASS} />
          <Text style={styles.primaryText}>Continue</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => void next()} style={styles.skip}>
          <Text style={styles.muted}>Skip for now</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingTop: space.xl, gap: 22, paddingBottom: 40 },
  title: { color: colors.text, fontSize: 32, fontWeight: '700', letterSpacing: -1 },
  subtitle: { color: colors.text, fontSize: 16, lineHeight: 23, marginTop: -12 },
  section: { gap: 10 },
  label: { color: colors.secondary, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  field: { minHeight: 52, borderRadius: 16, backgroundColor: colors.raised, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, color: colors.text, fontSize: 16, minHeight: 48 },
  action: { color: colors.text, fontSize: 15, fontWeight: '700' },
  dim: { opacity: 0.4 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.secondary, fontSize: 14 },
  textButton: { minHeight: 44, justifyContent: 'center' },
  pill: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: colors.text, justifyContent: 'center' },
  pillText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  pillDone: { backgroundColor: colors.raised },
  pillTextDone: { color: colors.secondary },
  buttons: { gap: 10 },
  option: { minHeight: 52, borderRadius: 16, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  optionText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  footer: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: 4 },
  primary: { minHeight: 58, borderRadius: radius.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  skip: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
