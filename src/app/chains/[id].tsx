import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import {
  chainInviteUrl,
  createChainInvite,
  declineChain,
  finishChain,
  getChain,
  passChain,
} from '@/features/chains/api';
import { chainPrompt } from '@/features/chains/prompts';
import { listFriends, type Friend } from '@/features/jello/api';
import { clipMediaAvailable, composeRewind } from '@/features/clips/media';
import { useAuth } from '@/features/auth/AuthProvider';
import { track } from '@/lib/analytics';

const remaining = (date: string | null) => {
  if (!date) return null;
  const ms = new Date(date).getTime() - Date.now();
  if (ms <= 0) return 'Expired';
  const hours = Math.ceil(ms / 3_600_000);
  return hours === 1 ? '1 hour left' : `${hours} hours left`;
};

export default function ChainDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id;
  const qc = useQueryClient();
  const chain = useQuery({
    queryKey: ['chain', id],
    queryFn: () => getChain(id),
    enabled: Boolean(id),
    refetchInterval: 30_000,
  });
  const friends = useQuery({ queryKey: ['friends', 'chain-pass'], queryFn: listFriends });
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const data = chain.data;
  const mine = Boolean(
    data && data.current_participant_id === me && data.turn_status === 'waiting',
  );
  const creator = data?.creator_id === me;
  const canPass =
    data?.status === 'active' &&
    data.current_participant_id === null &&
    (creator || data.contributions.at(-1)?.owner_id === me);
  const contributed = new Set(data?.contributions.map((x) => x.owner_id));
  const refresh = () => qc.invalidateQueries({ queryKey: ['chain', id] });
  const pass = async (friend: Friend) => {
    setBusy(true);
    try {
      await passChain(id, friend.id);
      track('chain_passed');
      setChoosing(false);
      await refresh();
    } catch (e) {
      Alert.alert('Thread not passed', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };
  const finish = async () => {
    setBusy(true);
    try {
      await finishChain(id);
      track('chain_completed');
      await refresh();
    } catch (e) {
      Alert.alert('Thread not finished', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };
  const inviteNew = async () => {
    setBusy(true);
    try {
      const token = await createChainInvite(id);
      track('chain_invitation_sent');
      await Share.share({
        message: `You’re next. Add your 3 seconds to “${data?.title ?? 'my Jello Thread'}”: ${chainInviteUrl(token)}`,
      });
    } catch (e) {
      Alert.alert('Invite not created', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };
  const exportVideo = async () => {
    if (!data || exporting) return;
    if (!clipMediaAvailable()) {
      Alert.alert('Update needed', 'Update jello to save this Thread.');
      return;
    }
    const clips = data.contributions.filter((x) => x.exportable && x.video_url);
    if (clips.length < 2) {
      Alert.alert('Not ready', 'At least two exportable clips are needed.');
      return;
    }
    setExporting(true);
    const folder = new Directory(Paths.cache, `chain-${id}`);
    try {
      folder.create({ intermediates: true, idempotent: true });
      const local = await Promise.all(
        clips.map(async (c, i) => ({
          uri: (
            await File.downloadFileAsync(c.video_url!, new File(folder, `${i}.mp4`), {
              idempotent: true,
            })
          ).uri,
          caption: c.display_name,
        })),
      );
      const result = await composeRewind(local, {
        title: data.title,
        subtitle: 'Jello Thread',
        closing: 'How far can 3 seconds go?',
      });
      track('chain_exported', { clips: local.length });
      if (await Sharing.isAvailableAsync()) {
        track('chain_share_sheet_opened');
        await Sharing.shareAsync(result.uri, {
          mimeType: 'video/mp4',
          UTI: 'public.mpeg-4',
          dialogTitle: 'Share your Jello Thread',
        });
      }
    } catch (e) {
      if (__DEV__) console.warn('[Thread] export failed', e);
      Alert.alert('Couldn’t make this Thread', 'Check your connection and try again.');
    } finally {
      try {
        folder.delete();
      } catch {}
      setExporting(false);
    }
  };
  if (chain.isLoading)
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#171717" />
      </View>
    );
  if (!data)
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>This Thread isn’t available.</Text>
      </View>
    );
  const prompt = chainPrompt(data.prompt_key);
  const state =
    data.status === 'completed'
      ? 'Completed'
      : mine
        ? 'Your turn'
        : data.turn_status === 'ready_to_pass'
          ? 'Passed'
          : data.turn_status[0]!.toUpperCase() + data.turn_status.slice(1);
  return (
    <SafeAreaView style={styles.screen}>
      <AmbientBackground />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.icon}>
          <SymbolView name="chevron.left" tintColor="#171717" size={21} />
        </Pressable>
        <Text style={styles.headerTitle}>Jello Thread</Text>
        <View style={styles.icon} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{data.title}</Text>
        <Text style={styles.instruction}>{prompt.instruction}</Text>
        <View style={styles.statusLine}>
          <View style={[styles.dot, mine && styles.dotLive]} />
          <Text style={styles.state}>{state}</Text>
          {remaining(data.turn_expires_at) && (
            <Text style={styles.time}>{remaining(data.turn_expires_at)}</Text>
          )}
        </View>
        <View style={styles.progress}>
          <Text style={styles.progressNumber}>{data.contributions.length}</Text>
          <Text style={styles.progressCopy}>of {data.target_count} clips</Text>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.min(100, (data.contributions.length / data.target_count) * 100)}%`,
                },
              ]}
            />
          </View>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.strip}
        >
          {data.contributions.map((c) => (
            <View key={c.id} style={styles.clip}>
              {c.poster_url ? (
                <Image source={c.poster_url} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <View style={StyleSheet.absoluteFill} />
              )}
              <Text style={styles.position}>{c.position}</Text>
              <Text numberOfLines={1} style={styles.name}>
                {c.display_name}
              </Text>
            </View>
          ))}
          <View style={styles.next}>
            <SymbolView name="plus" tintColor="#171717" size={22} />
          </View>
        </ScrollView>
        {data.current_participant_name && (
          <Text style={styles.waiting}>Waiting for {data.current_participant_name}</Text>
        )}
        {choosing && (
          <View style={styles.people}>
            <Text style={styles.peopleTitle}>Pass it to</Text>
            {(friends.data ?? [])
              .filter((f) => !contributed.has(f.id))
              .map((f) => (
                <Pressable
                  key={f.id}
                  disabled={busy}
                  onPress={() => void pass(f)}
                  style={styles.person}
                >
                  <Text style={styles.personName}>{f.display_name}</Text>
                  <Text style={styles.handle}>@{f.username}</Text>
                  <SymbolView name="arrow.right" tintColor="#171717" size={18} />
                </Pressable>
              ))}
            <Pressable disabled={busy} onPress={() => void inviteNew()} style={styles.person}>
              <Text style={styles.personName}>Invite someone new</Text>
              <Text style={styles.handle}>Secure link · expires in 7 days</Text>
              <SymbolView name="square.and.arrow.up" tintColor="#171717" size={18} />
            </Pressable>
          </View>
        )}
      </ScrollView>
      <View style={styles.actions}>
        {mine && (
          <Pressable
            onPress={() => router.push({ pathname: '/(tabs)', params: { chain: id } })}
            style={styles.primary}
          >
            <Text style={styles.primaryText}>Add Your 3 Seconds</Text>
          </Pressable>
        )}
        {canPass && !choosing && (
          <Pressable onPress={() => setChoosing(true)} style={styles.primary}>
            <Text style={styles.primaryText}>Pass the Thread</Text>
          </Pressable>
        )}
        {data.contributions.length > 0 && (
          <Pressable
            onPress={() => router.push({ pathname: '/chains/[id]/preview', params: { id } })}
            style={styles.secondary}
          >
            <Text style={styles.secondaryText}>Watch Thread</Text>
          </Pressable>
        )}
        {creator && data.contributions.length >= 2 && data.status === 'active' && (
          <Pressable disabled={busy} onPress={() => void finish()} style={styles.secondary}>
            <Text style={styles.secondaryText}>Reveal Thread</Text>
          </Pressable>
        )}
        {data.status === 'completed' && (
          <Pressable disabled={exporting} onPress={() => void exportVideo()} style={styles.primary}>
            {exporting ? (
              <ActivityIndicator color="#000" />
            ) : (
              <Text style={styles.primaryText}>Share Thread</Text>
            )}
          </Pressable>
        )}
        {mine && (
          <Pressable onPress={() => void declineChain(id).then(refresh)} style={styles.decline}>
            <Text style={styles.muted}>Decline</Text>
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FAF9F6' },
  center: { flex: 1, backgroundColor: '#FAF9F6', alignItems: 'center', justifyContent: 'center' },
  header: {
    height: 56,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: '#171717', fontSize: 17, fontWeight: '700' },
  content: { padding: 24, paddingBottom: 190 },
  title: { color: '#171717', fontSize: 40, lineHeight: 43, fontWeight: '900', letterSpacing: -1.4 },
  instruction: { color: '#6F6C67', fontSize: 16, lineHeight: 23, marginTop: 9, maxWidth: 350 },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 24 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#777' },
  dotLive: { backgroundColor: '#171717' },
  state: { color: '#171717', fontSize: 16, fontWeight: '800' },
  time: { color: '#A7A7AD', fontSize: 14, marginLeft: 'auto' },
  progress: { marginTop: 28 },
  progressNumber: { color: '#171717', fontSize: 54, fontWeight: '900', lineHeight: 56 },
  progressCopy: { color: '#A7A7AD', fontSize: 15 },
  progressTrack: { height: 4, backgroundColor: '#DDD9D2', borderRadius: 2, marginTop: 14 },
  progressFill: { height: 4, backgroundColor: '#171717', borderRadius: 2 },
  strip: { gap: 10, paddingVertical: 28 },
  clip: {
    width: 116,
    aspectRatio: 9 / 16,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#171719',
    justifyContent: 'space-between',
    padding: 10,
  },
  position: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '900',
    backgroundColor: '#0008',
    width: 24,
    height: 24,
    borderRadius: 12,
    textAlign: 'center',
    lineHeight: 24,
    overflow: 'hidden',
  },
  name: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '800',
    backgroundColor: '#0009',
    padding: 5,
    borderRadius: 8,
    overflow: 'hidden',
  },
  next: {
    width: 72,
    aspectRatio: 9 / 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#DDD9D2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  waiting: { color: '#171717', fontSize: 17, fontWeight: '700' },
  people: { marginTop: 28 },
  peopleTitle: { color: '#171717', fontSize: 22, fontWeight: '900', marginBottom: 10 },
  person: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#DDD9D2',
    gap: 8,
  },
  personName: { color: '#171717', fontSize: 16, fontWeight: '700' },
  handle: { color: '#777', fontSize: 14, flex: 1 },
  actions: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 24,
    gap: 8,
    backgroundColor: '#FAF9F6F2',
  },
  primary: {
    height: 56,
    borderRadius: 28,
    backgroundColor: '#171717',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: '#FFF', fontSize: 17, fontWeight: '900' },
  secondary: { height: 48, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: '#171717', fontSize: 16, fontWeight: '800' },
  decline: { height: 40, alignItems: 'center', justifyContent: 'center' },
  muted: { color: '#A7A7AD', fontSize: 14 },
});
