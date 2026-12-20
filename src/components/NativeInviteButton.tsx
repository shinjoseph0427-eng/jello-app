import { Pressable, Share, StyleSheet, Text } from 'react-native';
import { radius, paperActionText, paperActionSurface } from '@/theme/tokens';

type Props = { username: string };

export function NativeInviteButton({ username }: Props) {
  const clean = username.replace(/^@/, '');
  const share = () => Share.share({ message: `Add me on Jello as @${clean}. jello://friends?username=${encodeURIComponent(clean)}` });
  return <Pressable onPress={() => void share()} style={styles.button}><Text style={styles.text}>Share your Jello</Text></Pressable>;
}
const styles = StyleSheet.create({ button: { height: 52, borderRadius: radius.pill, ...paperActionSurface, alignItems: 'center', justifyContent: 'center' }, text: { ...paperActionText, color: '#FFFFFF', fontSize: 17 } });
