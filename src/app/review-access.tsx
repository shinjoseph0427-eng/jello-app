import { createClient } from '@supabase/supabase-js';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { Screen } from '@/components/Screen';
import { supabase } from '@/lib/supabase';
import { colors, space, paperActionText, paperActionSurface } from '@/theme/tokens';

export default function ReviewAccessScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const signIn = async () => {
    if (!supabase || !email.trim() || !password || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const reviewer = createClient(
        process.env.EXPO_PUBLIC_SUPABASE_URL!,
        process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
      );
      const { data } = await reviewer.auth.signInWithPassword({ email: email.trim(), password });
      if (!data.session || data.user?.app_metadata.review_demo !== true) {
        if (data.session) await reviewer.auth.signOut({ scope: 'local' });
        throw new Error('Use the demo credentials provided in App Review Information.');
      }
      const { error } = await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (error) throw error;
      setPassword('');
      router.replace('/(tabs)');
    } catch (error) {
      Alert.alert('Could not sign in', error instanceof Error ? error.message : 'Try again.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={styles.title}>App Review access</Text>
        {Platform.OS === 'web' ? (
          <Pressable accessibilityRole="link" style={styles.button}
            onPress={() => void Linking.openURL('jello://review-access').catch(() => undefined)}>
            <Text style={styles.buttonText}>Open in Jello</Text>
          </Pressable>
        ) : (
          <>
            <Text style={styles.copy}>Use the demo account listed in App Review Information.</Text>
            <TextInput accessibilityLabel="Demo email" placeholder="Demo email" placeholderTextColor={colors.secondary}
              keyboardAppearance="dark"
              autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address"
              value={email} onChangeText={setEmail} editable={!busy} style={styles.input} />
            <TextInput accessibilityLabel="Demo password" placeholder="Demo password" placeholderTextColor={colors.secondary}
              keyboardAppearance="dark"
              autoCapitalize="none" autoCorrect={false} autoComplete="current-password" secureTextEntry
              value={password} onChangeText={setPassword} editable={!busy} style={styles.input} />
            <Pressable accessibilityRole="button" disabled={busy || !email.trim() || !password}
              onPress={() => void signIn()} style={styles.button}>
              <Text style={styles.buttonText}>{busy ? 'Signing in…' : 'Sign in to demo account'}</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center', padding: space.lg, gap: 12 },
  title: { color: colors.text, fontSize: 30, fontWeight: '700' },
  copy: { color: colors.text, fontSize: 16, marginBottom: 8 },
  input: { minHeight: 48, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.surface, color: colors.text },
  button: { minHeight: 48, padding: 12, alignItems: 'center', justifyContent: 'center', borderRadius: 24, ...paperActionSurface },
  buttonText: { ...paperActionText, color: '#FFFFFF', fontSize: 16 },
});
