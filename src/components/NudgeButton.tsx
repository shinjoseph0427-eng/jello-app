import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';
import { listNudgeCooldowns, NudgeCooldownError, sendNudge, type Friend } from '@/features/jello/api';

export const nudgeCooldownsKey = ['nudge-cooldowns'] as const;
/** Friends who haven't shared a photo with you for this long can be nudged. */
export const NUDGE_AFTER_MS = 24 * 60 * 60 * 1000;

// Subtle, optional reminder. Only sent when the person taps it; the server enforces the cooldown.
export function NudgeButton({ friend }: { friend: Friend }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const { data: cooldowns, dataUpdatedAt } = useQuery({ queryKey: nudgeCooldownsKey, queryFn: listNudgeCooldowns, staleTime: 60_000 });
  // Compared with the fetch time (not render time); the server is the source of truth for the cooldown.
  const coolingDown = (cooldowns?.get(friend.id) ?? 0) > dataUpdatedAt;

  const nudge = async () => {
    if (busy || coolingDown) return;
    setBusy(true);
    try {
      await sendNudge(friend.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (error) {
      if (!(error instanceof NudgeCooldownError)) {
        Alert.alert('Nudge not sent', error instanceof Error ? error.message : 'Try again in a moment.');
      }
    } finally {
      await queryClient.invalidateQueries({ queryKey: nudgeCooldownsKey });
      setBusy(false);
    }
  };

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={coolingDown ? `${friend.display_name} was nudged` : `Nudge ${friend.display_name}`}
      accessibilityState={{ disabled: busy || coolingDown }} disabled={busy || coolingDown} hitSlop={6}
      onPress={() => void nudge()} style={({ pressed }) => [styles.pill, coolingDown && styles.done, pressed && styles.pressed]}>
      <Text style={[styles.label, coolingDown && styles.doneLabel]}>{coolingDown ? 'Nudged' : busy ? '…' : '👋 Nudge'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { minHeight: 32, paddingHorizontal: 12, borderRadius: 16, justifyContent: 'center', backgroundColor: '#EEECE7' },
  done: { backgroundColor: 'transparent' },
  pressed: { opacity: 0.7 },
  label: { color: '#171717', fontSize: 13, fontWeight: '700' },
  doneLabel: { color: '#8A8780' },
});
