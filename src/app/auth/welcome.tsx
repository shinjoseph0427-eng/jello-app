import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import { Image } from 'expo-image';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { colors, paperActionText, radius, space } from '@/theme/tokens';

// Onboarding step 1: static welcome. No animation, no device mockups.
export default function WelcomeScreen() {
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();
  const { session } = useAuth();
  const destination = returnTo?.startsWith('/invite/') || returnTo?.startsWith('/i/') ? returnTo : '/(tabs)';
  if (session) return <Redirect href={destination as never} />;
  const signIn = (mode: 'new' | 'returning') =>
    router.push({ pathname: '/auth/sign-in', params: { mode, ...(returnTo ? { returnTo } : {}) } });

  return (
    <Screen>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Image source={require('../../../assets/images/jello-white-logo.png')} tintColor={colors.text} style={styles.logo}
          contentFit="contain" accessibilityLabel="jello" />
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={styles.title}>Life in{'\n'}3 seconds.</Text>
          <Text style={styles.subtitle}>Capture little moments. Relive them together.</Text>
          <Text style={styles.tagline}>Live it. Share it. Rewind it.</Text>
        </View>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={() => signIn('new')}
            style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
            <GlassCapsule interactive tintColor={INK_GLASS} />
            <Text style={styles.primaryText}>Get started</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => signIn('returning')} style={styles.secondary}>
            <Text style={styles.secondaryText}>I already have an account</Text>
          </Pressable>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: space.lg, paddingBottom: space.xl },
  content: { flexGrow: 1, paddingTop: 16, width: '100%', maxWidth: 440, alignSelf: 'center' },
  logo: { width: '86%', maxWidth: 320, aspectRatio: 3, alignSelf: 'center', marginTop: 76, marginBottom: 24 },
  copy: { flexGrow: 1, justifyContent: 'center', alignItems: 'flex-start', gap: 12, paddingVertical: 40 },
  title: { ...paperActionText, color: colors.text, fontSize: 44, lineHeight: 46, letterSpacing: -2.2 },
  subtitle: { color: colors.secondary, fontSize: 16, lineHeight: 23, maxWidth: 310 },
  tagline: { color: colors.secondary, fontSize: 14, fontWeight: '600', marginTop: 2 },
  actions: { paddingTop: space.lg, paddingBottom: 8, gap: 8 },
  primary: { height: 62, borderRadius: radius.pill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  secondary: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.8 },
});
