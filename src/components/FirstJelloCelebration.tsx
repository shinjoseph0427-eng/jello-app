import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

type Props = { visible: boolean; onDone: () => void };

// Small moment after the very first jello is sent. Auto-dismisses; tap to close early.
export function FirstJelloCelebration({ visible, onDone }: Props) {
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(onDone, 2400);
    return () => clearTimeout(timer);
  }, [visible, onDone]);

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onDone}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onDone} style={styles.scrim}>
        <Text style={styles.emoji}>🎉</Text>
        <View>
          <Text accessibilityRole="header" style={styles.title}>first moment shared!</Text>
          <Text style={styles.copy}>now your friends add theirs 👀</Text>
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: '#000000D9', alignItems: 'center', justifyContent: 'center', gap: 18, padding: 32 },
  emoji: { fontSize: 72 },
  title: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', letterSpacing: -0.6, textAlign: 'center' },
  copy: { color: '#FFFFFFD0', fontSize: 16, textAlign: 'center', marginTop: 6 },
});
