import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { track } from '@/lib/analytics';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { FriendMultiSelect } from '@/components/FriendMultiSelect';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { createGroup } from '@/features/groups/api';
import { groupsQuery } from '@/features/groups/queries';
import { friendsQuery } from '@/features/jello/momentsQuery';
import { colors, space } from '@/theme/tokens';

export default function NewGroupScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { session } = useAuth();
  const userId = session?.user.id;
  const queryClient = useQueryClient();
  const { data: friends = [], isLoading } = useQuery(friendsQuery(userId));
  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();

  const toggle = (id: string) => setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  const create = async () => {
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const groupId = await createGroup(trimmed, selectedIds);
      track('group_created', { members: selectedIds.length + 1 });
      await queryClient.invalidateQueries({ queryKey: groupsQuery(userId).queryKey });
      // From onboarding, return to the Connect step so the rest of setup still runs.
      if (from === 'onboarding') router.back();
      else router.dismissTo({ pathname: '/(tabs)/moments', params: { group: groupId } });
    } catch (error) {
      Alert.alert('Could not create group', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.back()} style={styles.icon}>
            <SymbolView name="xmark" tintColor={colors.text} size={18} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>New group</Text>
          <View style={styles.icon} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <TextInput value={name} onChangeText={setName} placeholder="Group name" placeholderTextColor={colors.secondary}
            maxLength={40} autoFocus returnKeyType="done" style={styles.input} accessibilityLabel="Group name" />
          <Text style={styles.hint}>Only people in the group see what’s shared in it. You can also invite people with a link later.</Text>
          <Text accessibilityRole="header" style={styles.section}>Add friends{selectedIds.length ? ` · ${selectedIds.length}` : ''}</Text>
          {isLoading ? <ActivityIndicator color={colors.text} />
            : friends.length ? <FriendMultiSelect friends={friends} selectedIds={selectedIds} onToggle={toggle} />
            : <Text style={styles.hint}>No friends yet. Create the group and share its invite link.</Text>}
        </ScrollView>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !trimmed || busy }} disabled={!trimmed || busy}
          onPress={() => void create()} style={[styles.create, (!trimmed || busy) && styles.disabled]}>
          <GlassCapsule interactive tintColor={INK_GLASS} />
          {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.createText}>Create group</Text>}
        </Pressable>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, paddingTop: space.sm },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  content: { padding: space.md, gap: 12, paddingBottom: 40 },
  input: { minHeight: 54, borderRadius: 16, backgroundColor: colors.raised, color: colors.text, fontSize: 18, fontWeight: '700', paddingHorizontal: 16 },
  hint: { color: colors.secondary, fontSize: 13, lineHeight: 18 },
  section: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 10 },
  create: { minHeight: 56, margin: space.md, borderRadius: 28, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  createText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  disabled: { opacity: 0.45 },
});
