import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FriendAvatarCircle } from '@/components/FriendAvatarCircle';
import type { Friend } from '@/features/jello/api';
import { colors } from '@/theme/tokens';

/** Checklist of friends; `disabledIds` are shown as already added. */
export function FriendMultiSelect({ friends, selectedIds, onToggle, disabledIds = [] }: {
  friends: Friend[]; selectedIds: string[]; onToggle: (id: string) => void; disabledIds?: string[];
}) {
  return (
    <View>
      {friends.map((friend) => {
        const added = disabledIds.includes(friend.id);
        const checked = added || selectedIds.includes(friend.id);
        return (
          <Pressable key={friend.id} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: added }}
            disabled={added} onPress={() => onToggle(friend.id)} style={[styles.row, added && styles.added]}>
            <FriendAvatarCircle name={friend.display_name} avatarPath={friend.avatar_path} personId={friend.id} size={40} />
            <View style={styles.copy}>
              <Text numberOfLines={1} style={styles.name}>{friend.display_name}</Text>
              <Text numberOfLines={1} style={styles.username}>{added ? 'Already in this group' : `@${friend.username}`}</Text>
            </View>
            <View style={[styles.check, checked && styles.checkOn]}>
              {checked && <SymbolView name="checkmark" tintColor="#19191D" size={14} />}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12 },
  added: { opacity: 0.5 },
  copy: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 16, fontWeight: '700' },
  username: { color: colors.secondary, fontSize: 13, marginTop: 1 },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: '#FFFFFF55', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
});
