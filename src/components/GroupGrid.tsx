import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FriendAvatarCircle } from '@/components/FriendAvatarCircle';
import type { GroupSlot } from '@/features/groups/queries';
import { colors } from '@/theme/tokens';

const GAP = 4;

export function timeAgo(iso: string, now: number) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

/**
 * Adaptive group canvas. 1–4 members share one 4:5 canvas (1 / side by side / 1 over 2 / 2×2);
 * larger groups become a two-column grid the parent scrolls. Slot order is fixed by the caller,
 * so a new photo only redraws its owner's tile.
 */
export function GroupGrid({ slots, width, now, onPressSlot, waitingLabel = 'Waiting...' }: {
  slots: GroupSlot[];
  width: number;
  now: number;
  onPressSlot: (slot: GroupSlot) => void;
  /** Past days have nothing to wait for. */
  waitingLabel?: string;
}) {
  const count = slots.length;
  if (!count) return null;
  const tile = (slot: GroupSlot, w: number, h: number) => (
    <GroupTile key={slot.member.user_id} slot={slot} width={w} height={h} now={now}
      waitingLabel={waitingLabel} onPress={() => onPressSlot(slot)} />
  );

  if (count > 4) {
    const w = (width - GAP) / 2;
    return (
      <View style={[styles.wrap, { width, gap: GAP }]}>
        {slots.map((slot) => tile(slot, w, w * 4 / 3))}
      </View>
    );
  }

  const height = Math.round(width * 1.25);
  const half = (width - GAP) / 2;
  const halfH = (height - GAP) / 2;
  if (count === 1) return <View style={{ width, height }}>{tile(slots[0]!, width, height)}</View>;
  if (count === 2) return <View style={[styles.row, { width, height }]}>{slots.map((slot) => tile(slot, half, height))}</View>;
  if (count === 3) return (
    <View style={{ width, height, gap: GAP }}>
      {tile(slots[0]!, width, halfH)}
      <View style={styles.row}>{slots.slice(1).map((slot) => tile(slot, half, halfH))}</View>
    </View>
  );
  return <View style={[styles.wrap, { width, height, gap: GAP }]}>{slots.map((slot) => tile(slot, half, halfH))}</View>;
}

function GroupTile({ slot, width, height, now, waitingLabel, onPress }: {
  slot: GroupSlot; width: number; height: number; now: number; waitingLabel: string; onPress: () => void;
}) {
  const { member, latest, isMe } = slot;
  const name = isMe ? 'You' : member.display_name;
  const label = latest
    ? `${name}, ${latest.media_type === 'video' ? 'clip' : 'photo'} from ${timeAgo(latest.created_at, now)} ago`
    : isMe ? 'Tap to record a clip for this group' : `${member.display_name}, waiting`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.tile, { width, height }, pressed && styles.pressed]}>
      {latest?.url ? (
        <>
          {/* Aspect-fit over a blurred copy: the photo is never cropped to fit the tile. */}
          <Image source={latest.url} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={24} />
          <View style={[StyleSheet.absoluteFill, styles.dim]} />
          <Image source={latest.url} style={StyleSheet.absoluteFill} contentFit="contain" transition={180}
            recyclingKey={latest.id} />
          <View style={styles.caption}>
            <Text numberOfLines={1} style={styles.captionText}>{latest.media_type === 'video' ? '▶︎ ' : ''}{name} · {timeAgo(latest.created_at, now)}</Text>
          </View>
        </>
      ) : latest ? (
        <View style={styles.center}><Text style={styles.waiting}>Loading…</Text></View>
      ) : isMe ? (
        <View style={styles.center}>
          <SymbolView name="camera.fill" tintColor={colors.secondary} size={Math.min(30, width / 5)} />
          <Text style={styles.waitingName}>Tap to capture</Text>
        </View>
      ) : (
        <View style={styles.center}>
          <FriendAvatarCircle name={member.display_name} avatarPath={member.avatar_path} personId={member.user_id}
            size={Math.min(56, Math.max(28, width / 3.2))} />
          <Text numberOfLines={1} style={styles.waitingName}>{member.display_name}</Text>
          {waitingLabel ? <Text style={styles.waiting}>{waitingLabel}</Text> : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: GAP },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { overflow: 'hidden', borderRadius: 18, borderCurve: 'continuous', backgroundColor: colors.raised },
  pressed: { opacity: 0.85 },
  dim: { backgroundColor: '#00000033' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8 },
  waitingName: { color: colors.text, fontSize: 14, fontWeight: '700', maxWidth: '90%' },
  waiting: { color: colors.secondary, fontSize: 12, fontWeight: '600' },
  caption: { position: 'absolute', left: 8, bottom: 8, maxWidth: '85%', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: '#0000007A' },
  captionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
});
