import type { PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';

export function InvitePaper({ children }: PropsWithChildren) {
  return (
    <View style={styles.note}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  note: {
    width: '100%',
    maxWidth: 510,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: '12%',
    paddingTop: 46,
    paddingBottom: 38,
  },
});
