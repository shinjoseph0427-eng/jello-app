import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { FriendMultiSelect } from '@/components/FriendMultiSelect';
import { Body, EditorialTitle, Eyebrow, PrimaryButton, Rule, ScreenHeader } from '@/components/thread/ui';
import { createChain, createGroupChain } from '@/features/chains/api';
import { chainPrompts, type ChainPrompt } from '@/features/chains/prompts';
import { GROUP_SLOT_OPTIONS, SELF_START_SLOTS } from '@/features/chains/rules';
import { listFriends } from '@/features/jello/api';
import { track } from '@/lib/analytics';
import { colors, space, tertiaryText, type } from '@/theme/tokens';

/**
 * Two ways to start a Thread (rules: src/features/chains/rules.ts).
 * - mode=self: pick a prompt, record first, then pass it on. Always 5.
 * - group (default): name it, choose 5 or 10, add friends now or leave spots open.
 */
export default function NewChainScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return mode === 'self' ? <SelfStart /> : <GroupStart />;
}

function Frame({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AmbientBackground />
      <ScreenHeader icon="xmark" onBack={() => router.back()} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>{children}</ScrollView>
        <View style={styles.footer}>{footer}</View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function SelfStart() {
  const [selected, setSelected] = useState<ChainPrompt>(chainPrompts[0]!);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const title = selected.key === 'custom' ? custom.trim() : selected.title;

  const start = async () => {
    if (!title || busy) return;
    setBusy(true);
    try {
      const id = await createChain(selected.key, title,
        selected.key === 'custom' ? `Record 3 seconds for “${title}”.` : selected.instruction, SELF_START_SLOTS);
      track('chain_created', { prompt: selected.key });
      router.replace({ pathname: '/(tabs)', params: { chain: id } });
    } catch (error) {
      Alert.alert('Thread not started', error instanceof Error ? error.message : 'Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Frame footer={<PrimaryButton label="Record your 3 seconds" icon="camera" busy={busy} disabled={!title} onPress={() => void start()} />}>
      <Eyebrow>New Thread · {SELF_START_SLOTS} people</Eyebrow>
      <EditorialTitle>How far can 3 seconds go?</EditorialTitle>
      <Body muted>Pick a prompt, record your moment, pass it on.</Body>
      <View style={styles.list} accessibilityRole="radiogroup">
        {chainPrompts.map((prompt) => {
          const active = selected.key === prompt.key;
          return (
            <Pressable key={prompt.key} accessibilityRole="radio" accessibilityState={{ checked: active }}
              accessibilityHint={prompt.instruction} onPress={() => setSelected(prompt)} style={styles.prompt}>
              <Text style={[styles.promptTitle, !active && styles.promptIdle]}>{prompt.title}</Text>
              {active && <Text style={styles.promptInstruction}>{prompt.instruction}</Text>}
            </Pressable>
          );
        })}
      </View>
      {selected.key === 'custom' && (
        <TextInput accessibilityLabel="Custom Thread prompt" value={custom} onChangeText={(value) => setCustom(value.slice(0, 80))}
          autoFocus placeholder="What should everyone record?" placeholderTextColor={tertiaryText} style={styles.input} returnKeyType="done" />
      )}
    </Frame>
  );
}

function GroupStart() {
  const [name, setName] = useState('');
  const [slots, setSlots] = useState<(typeof GROUP_SLOT_OPTIONS)[number]>(5);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const friends = useQuery({ queryKey: ['friends', 'chain-pass'], queryFn: listFriends });
  const title = name.trim();
  const maxMembers = slots - 1;
  // Shrinking to 5 keeps the first four picks, so the group never has more people than spots.
  const chosen = memberIds.slice(0, maxMembers);

  const toggle = (id: string) => setMemberIds((current) => {
    const list = current.slice(0, maxMembers);
    if (list.includes(id)) return list.filter((value) => value !== id);
    if (list.length >= maxMembers) {
      Alert.alert('No spots left', `A ${slots}-person Thread fits you and ${maxMembers} friends.`);
      return list;
    }
    return [...list, id];
  });
  const create = async () => {
    if (!title || busy) return;
    setBusy(true);
    try {
      const id = await createGroupChain(title, slots, chosen);
      track('chain_created', { prompt: 'custom' });
      track('group_created', { members: chosen.length + 1 });
      router.replace({ pathname: '/chains/[id]', params: { id } });
    } catch (error) {
      Alert.alert('Group not created', error instanceof Error ? error.message : 'Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Frame footer={<PrimaryButton label="Create group" icon="plus" busy={busy} disabled={!title} onPress={() => void create()} />}>
      <Eyebrow>New group</Eyebrow>
      <EditorialTitle>Name your group.</EditorialTitle>
      <Body muted>It becomes a Thread card. Add friends now or leave spots open and pass it later.</Body>
      <TextInput accessibilityLabel="Group name" value={name} onChangeText={(value) => setName(value.slice(0, 40))}
        autoFocus placeholder="Group name" placeholderTextColor={tertiaryText} style={styles.input} returnKeyType="done" />
      <Rule style={styles.rule} />
      <View style={styles.lengthRow}>
        <Text style={styles.lengthLabel}>Spots</Text>
        {GROUP_SLOT_OPTIONS.map((count) => (
          <Pressable key={count} accessibilityRole="radio" accessibilityState={{ checked: slots === count }}
            accessibilityLabel={`${count} people`} onPress={() => setSlots(count)}
            hitSlop={8} style={[styles.lengthOption, slots === count && styles.lengthActive]}>
            <Text style={[styles.lengthText, slots === count && styles.lengthTextActive]}>{count}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.section}>Add friends · {chosen.length}/{maxMembers}</Text>
      {friends.isLoading ? <ActivityIndicator color={colors.text} />
        : friends.data?.length ? <FriendMultiSelect friends={friends.data} selectedIds={chosen} onToggle={toggle} />
        : <Body muted>No friends yet. Create it and pass it with a link.</Body>}
    </Frame>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingBottom: 40, gap: 10, width: '100%', maxWidth: 520, alignSelf: 'center' },
  list: { marginTop: 22 },
  prompt: { paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  promptTitle: { ...type.title, color: colors.text },
  promptIdle: { color: tertiaryText },
  promptInstruction: { ...type.body, color: colors.secondary, marginTop: 4, maxWidth: 360 },
  input: { ...type.body, minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.text, color: colors.text, marginTop: 4 },
  rule: { marginVertical: 22 },
  lengthRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  lengthLabel: { ...type.headline, color: colors.text, flex: 1 },
  lengthOption: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  lengthActive: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  lengthText: { ...type.headline, color: colors.text },
  lengthTextActive: { color: '#171717' },
  section: { ...type.headline, color: colors.text, marginTop: 22 },
  footer: { paddingHorizontal: space.lg, paddingTop: 10, paddingBottom: 12, width: '100%', maxWidth: 520, alignSelf: 'center' },
});
