import { StyleSheet, Text, View } from 'react-native';
import { FriendAvatarCircle } from '@/components/FriendAvatarCircle';
import type { Chain } from '@/features/chains/api';
import { colors, tertiaryText, type } from '@/theme/tokens';

/** After the reveal: the path the Thread travelled, one person after another. Blocked people are already removed server-side. */
export function ThreadMap({ chain, me }: { chain: Chain; me: string | undefined }) {
  const avatarFor = (id: string) => chain.participants.find((person) => person.user_id === id)?.avatar_path ?? null;
  const steps = [...chain.contributions].sort((a, b) => a.position - b.position);
  if (steps.length < 2) return null;
  return (
    <View accessibilityRole="list" accessibilityLabel="How this Thread travelled">
      {steps.map((step, index) => {
        const name = step.owner_id === me ? 'You' : step.display_name;
        const label = index === 0 ? 'started it' : `picked it up · ${index + 1}`;
        return (
          <View key={step.id} accessible accessibilityLabel={`${name}, ${label}`} style={styles.row}>
            <View style={styles.rail}>
              {index > 0 && <View style={[styles.line, styles.lineTop]} />}
              <FriendAvatarCircle name={step.display_name} avatarPath={avatarFor(step.owner_id)} personId={step.owner_id} size={30} />
              {index < steps.length - 1 && <View style={[styles.line, styles.lineBottom]} />}
            </View>
            <Text style={styles.name}>{name}</Text>
            <Text style={styles.label}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rail: { width: 30, height: 48, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', left: 14.5, width: 1, backgroundColor: colors.hairline },
  lineTop: { top: 0, height: 9 },
  lineBottom: { bottom: 0, height: 9 },
  name: { ...type.headline, color: colors.text },
  label: { ...type.caption, color: tertiaryText, marginLeft: 'auto' },
});
