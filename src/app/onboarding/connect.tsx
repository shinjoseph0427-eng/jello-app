import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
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
import { addInviteSlot, INVITE_SLOTS, removeInviteSlot, useInviteSlots, type InviteSlot } from '@/features/onboarding/inviteSlots';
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
  const [picking, setPicking] = useState(false);
  const invited = useInviteSlots();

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
    addInviteSlot({ id: person.id, name: person.display_name, avatarPath: person.avatar_path, userId: person.id });
    void Haptics.selectionAsync().catch(() => undefined);
    void sendFriendRequest(person.id).catch((error) => {
      setSent((current) => current.filter((id) => id !== person.id));
      removeInviteSlot(person.id);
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

  // Best-converting path first: a personal text to someone in your Contacts. Username search is the backup.
  const openSlot = () => router.push('/onboarding/invite');
  const openSearch = () => { setPicking((open) => !open); setResults(null); setQuery(''); };

  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>Invite your first 5</Text>
        <Text style={styles.subtitle}>A Thread fills with 5 moments. Text the people you’d actually send one to.</Text>

        <SlotRing invited={invited} onPressSlot={openSlot} />
        <Text style={styles.counter}>{invited.length}/{SLOTS} invited</Text>
        <View style={styles.panelActions}>
          <Pressable accessibilityRole="button" onPress={openSlot} style={styles.option}>
            <SymbolView name="message.fill" size={16} tintColor={colors.text} /><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.optionText}>Text from Contacts</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={openSearch} style={styles.option}>
            <SymbolView name="at" size={16} tintColor={colors.text} /><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.optionText}>Username</Text>
          </Pressable>
        </View>

        {picking && (
          <View style={styles.panel}>
            <GlassCapsule radius={24} />
            <View style={styles.field}>
              <TextInput autoFocus value={query} onChangeText={setQuery} onSubmitEditing={() => void search()} placeholder="Name or @username"
                keyboardAppearance="dark" placeholderTextColor={colors.secondary} autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={styles.input} />
              {searching ? <ActivityIndicator color={colors.text} /> : (
                <Pressable accessibilityRole="button" onPress={() => void search()} hitSlop={8}><Text style={styles.action}>Search</Text></Pressable>
              )}
            </View>
            {results?.length === 0 && <Text style={styles.muted}>No one found. Share your link instead.</Text>}
            {results?.map((person) => {
              const requested = sent.includes(person.id);
              return (
                <View key={person.id} style={styles.row}>
                  <FriendAvatarCircle name={person.display_name} avatarPath={person.avatar_path} personId={person.id} size={40} />
                  <View style={styles.flex}>
                    <Text numberOfLines={1} style={styles.name}>{person.display_name}</Text>
                    <Text numberOfLines={1} style={styles.muted}>@{person.username}</Text>
                  </View>
                  <Pressable accessibilityRole="button" disabled={requested || invited.length >= SLOTS} onPress={() => { add(person); setPicking(false); }}
                    style={[styles.pill, requested && styles.pillDone]}>
                    <Text style={[styles.pillText, requested && styles.pillTextDone]}>{requested ? 'Invited' : 'Invite'}</Text>
                  </Pressable>
                </View>
              );
            })}
            <Pressable accessibilityRole="button" onPress={() => void shareLink()} hitSlop={8} style={styles.textButton}>
              <Text style={styles.action}>Or share your invite link ›</Text>
            </Pressable>
          </View>
        )}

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
          <Text style={styles.label}>Got an invite link?</Text>
          <View style={[styles.field, styles.fieldGlass]}>
            <GlassCapsule radius={16} />
            <TextInput value={link} onChangeText={setLink} onSubmitEditing={openLink} placeholder="Paste it here"
              keyboardAppearance="dark"
              placeholderTextColor={colors.secondary} autoCapitalize="none" autoCorrect={false} style={styles.input} />
            <Pressable accessibilityRole="button" disabled={!link.trim()} onPress={openLink} hitSlop={8}>
              <Text style={[styles.action, !link.trim() && styles.dim]}>Join</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Pressable accessibilityRole="button" onPress={() => void next()} style={styles.primary}>
          <GlassCapsule interactive clear />
          <Text style={styles.primaryText}>Continue</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => void next()} style={styles.skip}>
          <Text style={styles.muted}>Skip for now</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const SLOTS = INVITE_SLOTS;
const RING = 260;
const SLOT = 68;

// Five glass circles slowly orbit you; avatars counter-rotate so faces stay upright.
function SlotRing({ invited, onPressSlot }: { invited: InviteSlot[]; onPressSlot: () => void }) {
  const reduceMotion = useReducedMotion();
  const spin = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    spin.value = withRepeat(withTiming(360, { duration: 40_000, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(spin);
  }, [reduceMotion, spin]);
  const ringStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  const uprightStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${-spin.value}deg` }] }));
  const radiusPx = (RING - SLOT) / 2;
  return <View style={styles.ring}>
    <View style={styles.orbit} />
    <View style={styles.me}><GlassCapsule radius={44} /><Text style={styles.meText}>you</Text></View>
    <Animated.View style={[StyleSheet.absoluteFill, ringStyle]}>
      {Array.from({ length: SLOTS }, (_, index) => {
        const angle = (index / SLOTS) * Math.PI * 2 - Math.PI / 2;
        const person = invited[index];
        return <Animated.View key={index} style={[styles.slot, { left: RING / 2 + radiusPx * Math.cos(angle) - SLOT / 2, top: RING / 2 + radiusPx * Math.sin(angle) - SLOT / 2 }, uprightStyle]}>
          <Pressable accessibilityRole="button" accessibilityLabel={person ? `${person.name} invited` : `Invite friend ${index + 1}`}
            disabled={Boolean(person)} onPress={onPressSlot} style={({ pressed }) => [styles.slotInner, pressed && styles.pressed]}>
            <GlassCapsule interactive radius={SLOT / 2} />
            {person ? person.image
              ? <Image source={person.image} style={styles.slotPhoto} />
              : <FriendAvatarCircle name={person.name} avatarPath={person.avatarPath ?? null} personId={person.userId} size={SLOT - 8} />
              : <SymbolView name="plus" size={22} weight="semibold" tintColor={colors.text} />}
          </Pressable>
        </Animated.View>;
      })}
    </Animated.View>
  </View>;
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingTop: space.xl, gap: 22, paddingBottom: 40 },
  title: { color: colors.text, fontSize: 32, fontWeight: '700', letterSpacing: -1 },
  subtitle: { color: colors.text, fontSize: 16, lineHeight: 23, marginTop: -12 },
  section: { gap: 10 },
  label: { color: colors.secondary, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  field: { minHeight: 52, borderRadius: 16, backgroundColor: '#FFFFFF14', paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, color: colors.text, fontSize: 16, minHeight: 48 },
  action: { color: colors.text, fontSize: 15, fontWeight: '700' },
  dim: { opacity: 0.4 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.secondary, fontSize: 14 },
  textButton: { minHeight: 44, justifyContent: 'center' },
  pill: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  pillText: { color: '#171717', fontWeight: '700', fontSize: 14 },
  pillDone: { backgroundColor: colors.raised },
  pillTextDone: { color: colors.secondary },
  fieldGlass: { overflow: 'hidden', backgroundColor: 'transparent' },
  counter: { color: colors.secondary, fontSize: 14, fontWeight: '700', textAlign: 'center', marginTop: -8 },
  ring: { width: RING, height: RING, alignSelf: 'center', marginTop: 8 },
  orbit: { position: 'absolute', left: SLOT / 2, top: SLOT / 2, right: SLOT / 2, bottom: SLOT / 2, borderRadius: RING, borderWidth: 1, borderColor: '#FFFFFF22', borderStyle: 'dashed' },
  me: { position: 'absolute', left: RING / 2 - 44, top: RING / 2 - 44, width: 88, height: 88, borderRadius: 44, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  meText: { color: colors.text, fontSize: 16, fontWeight: '800' },
  slot: { position: 'absolute', width: SLOT, height: SLOT },
  slotPhoto: { width: SLOT - 8, height: SLOT - 8, borderRadius: (SLOT - 8) / 2 },
  slotInner: { flex: 1, borderRadius: SLOT / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.75, transform: [{ scale: 0.95 }] },
  panel: { borderRadius: 24, overflow: 'hidden', padding: 14, gap: 10 },
  panelActions: { flexDirection: 'row', gap: 10 },
  option: { flex: 1, minHeight: 46, borderRadius: 23, backgroundColor: '#FFFFFF1F', paddingHorizontal: 14, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  optionText: { color: colors.text, flexShrink: 1, fontSize: 15, fontWeight: '700' },
  footer: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: 4 },
  primary: { minHeight: 58, borderRadius: radius.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  skip: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
