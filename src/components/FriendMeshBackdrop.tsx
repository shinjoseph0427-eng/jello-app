import { StyleSheet, View } from 'react-native';

export function FriendMeshBackdrop({ hue }: { hue: number }) {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: `hsl(${hue * 360}, 30%, 26%)` }]} />;
}
