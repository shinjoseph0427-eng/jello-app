import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

// Static photo backdrop for the welcome and profile steps (no motion).
export function OnboardingBackground() {
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
      <Image source={require('../../assets/images/onboarding-portrait.png')}
        style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="center" />
      <View style={styles.scrim} />
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: '#00000089' },
});
