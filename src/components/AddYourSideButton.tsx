import { Image } from 'expo-image';
import { Pressable, StyleSheet } from 'react-native';

export function AddYourSideButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Your turn: add your photo"
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Image source={require('../../assets/images/add-your-side-lettering.png')}
        style={styles.label} contentFit="contain" accessible={false} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 24,
    backgroundColor: '#FFFFFF12',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FFFFFF80',
    boxShadow: '0 0 10px #FFFFFF45',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { width: 148, height: 49 },
  pressed: { opacity: 0.76 },
});
