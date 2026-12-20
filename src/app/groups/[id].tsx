import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { FriendAvatarCircle } from '@/components/FriendAvatarCircle';
import { FriendMultiSelect } from '@/components/FriendMultiSelect';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { addGroupMembers, createGroupInvite, groupInviteUrl, leaveGroup, renameGroup } from '@/features/groups/api';
import { groupMembersQuery, groupsQuery } from '@/features/groups/queries';
import { friendsQuery } from '@/features/jello/momentsQuery';
import { colors, space } from '@/theme/tokens';

export default function GroupSettingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const userId = session?.user.id;
  const queryClient = useQueryClient();
  const { data: groups } = useQuery(groupsQuery(userId));
  const group = groups?.find((item) => item.id === id);
  const members = useQuery(groupMembersQuery(id));
  const { data: friends = [] } = useQuery(friendsQuery(userId));
  const [name, setName] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState<'rename' | 'add' | 'invite' | 'leave' | null>(null);
  const memberIds = (members.data ?? []).map((member) => member.user_id);

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: groupsQuery(userId).queryKey }),
    queryClient.invalidateQueries({ queryKey: groupMembersQuery(id).queryKey }),
  ]);
  const fail = (title: string) => (error: unknown) => Alert.alert(title, error instanceof Error ? error.message : 'Try again.');

  const saveName = () => {
    const next = name?.trim();
    if (!next || !group || next === group.name) { setName(null); return; }
    setBusy('rename');
    void renameGroup(id, next).then(refresh).then(() => setName(null)).catch(fail('Could not rename')).finally(() => setBusy(null));
  };
  const add = () => {
    if (!selectedIds.length) return;
    setBusy('add');
    void addGroupMembers(id, selectedIds).then(refresh).then(() => { setAdding(false); setSelectedIds([]); })
      .catch(fail('Could not add friends')).finally(() => setBusy(null));
  };
  const invite = () => {
    setBusy('invite');
    void createGroupInvite(id)
      .then((token) => Share.share({ message: `join "${group?.name ?? 'my group'}" on jello 👀 ${groupInviteUrl(token)}` }))
      .catch(fail('Invite unavailable')).finally(() => setBusy(null));
  };
  const leave = () => Alert.alert(`Leave ${group?.name ?? 'this group'}?`, 'You will stop seeing new clips from this group. What you already shared stays with the group.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Leave', style: 'destructive', onPress: () => {
      setBusy('leave');
      void leaveGroup(id).then(refresh).then(() => router.dismissTo('/(tabs)/moments'))
        .catch(fail('Could not leave')).finally(() => setBusy(null));
    } },
  ]);

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={styles.icon}>
          <SymbolView name="chevron.left" tintColor={colors.text} size={18} />
        </Pressable>
        <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>{group?.name ?? 'Group'}</Text>
        <View style={styles.icon} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.label}>Name</Text>
        {name === null ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Rename group" onPress={() => setName(group?.name ?? '')} style={styles.field}>
            <Text style={styles.fieldText}>{group?.name ?? '—'}</Text>
            <SymbolView name="pencil" tintColor={colors.secondary} size={16} />
          </Pressable>
        ) : (
          <View style={styles.field}>
            <TextInput value={name} onChangeText={setName} maxLength={40} autoFocus onSubmitEditing={saveName}
              returnKeyType="done" style={[styles.fieldText, styles.flex]} accessibilityLabel="Group name" />
            {busy === 'rename' ? <ActivityIndicator color={colors.text} /> : (
              <Pressable accessibilityRole="button" onPress={saveName} hitSlop={8}><Text style={styles.save}>Save</Text></Pressable>
            )}
          </View>
        )}

        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={() => setAdding(true)} style={styles.action}>
            <SymbolView name="person.badge.plus" tintColor={colors.text} size={18} />
            <Text style={styles.actionText}>Add friends</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={invite} style={styles.action}>
            {busy === 'invite' ? <ActivityIndicator color={colors.text} /> : <SymbolView name="link" tintColor={colors.text} size={18} />}
            <Text style={styles.actionText}>Share invite link</Text>
          </Pressable>
        </View>

        <Text style={styles.label}>Members{members.data ? ` · ${members.data.length}` : ''}</Text>
        {members.isLoading ? <ActivityIndicator color={colors.text} /> : members.isError ? (
          <Pressable accessibilityRole="button" onPress={() => void members.refetch()}><Text style={styles.muted}>Could not load members. Tap to retry.</Text></Pressable>
        ) : members.data?.map((member) => (
          <View key={member.user_id} style={styles.member}>
            <FriendAvatarCircle name={member.display_name} avatarPath={member.avatar_path} personId={member.user_id} size={40} />
            <View style={styles.flex}>
              <Text numberOfLines={1} style={styles.memberName}>{member.user_id === userId ? `${member.display_name} (you)` : member.display_name}</Text>
              <Text numberOfLines={1} style={styles.muted}>@{member.username}</Text>
            </View>
          </View>
        ))}

        <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={leave} style={styles.leave}>
          {busy === 'leave' ? <ActivityIndicator color={colors.danger} /> : <Text style={styles.leaveText}>Leave group</Text>}
        </Pressable>
      </ScrollView>

      <Modal visible={adding} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setAdding(false)}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Pressable accessibilityRole="button" onPress={() => { setAdding(false); setSelectedIds([]); }} style={styles.textButton}>
              <Text style={styles.muted}>Cancel</Text>
            </Pressable>
            <Text style={styles.title}>Add friends</Text>
            <Pressable accessibilityRole="button" disabled={!selectedIds.length || busy === 'add'} onPress={add} style={styles.textButton}>
              {busy === 'add' ? <ActivityIndicator color={colors.text} /> : <Text style={[styles.save, !selectedIds.length && styles.dim]}>Add</Text>}
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.content}>
            {friends.length ? (
              <FriendMultiSelect friends={friends} selectedIds={selectedIds} disabledIds={memberIds}
                onToggle={(friendId) => setSelectedIds((current) => current.includes(friendId) ? current.filter((value) => value !== friendId) : [...current, friendId])} />
            ) : <Text style={styles.muted}>No friends yet. Share the invite link instead.</Text>}
          </ScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: space.md, paddingTop: space.sm },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  textButton: { minWidth: 60, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  title: { flexShrink: 1, color: colors.text, fontSize: 18, fontWeight: '700' },
  content: { padding: space.md, gap: 10, paddingBottom: 60 },
  label: { color: colors.secondary, fontSize: 13, fontWeight: '700', marginTop: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
  field: { minHeight: 52, borderRadius: 16, backgroundColor: colors.raised, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  fieldText: { color: colors.text, fontSize: 17, fontWeight: '700' },
  save: { color: colors.text, fontSize: 16, fontWeight: '700' },
  dim: { opacity: 0.4 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  action: { flex: 1, minHeight: 52, borderRadius: 16, backgroundColor: colors.raised, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  actionText: { color: colors.text, fontWeight: '700', fontSize: 14 },
  member: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  memberName: { color: colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.secondary, fontSize: 14 },
  leave: { minHeight: 52, marginTop: 24, borderRadius: 16, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  leaveText: { color: colors.danger, fontSize: 16, fontWeight: '700' },
  sheet: { flex: 1, backgroundColor: colors.canvas },
});
