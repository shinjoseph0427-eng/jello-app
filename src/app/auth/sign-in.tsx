import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Link, Redirect, router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { Screen } from '@/components/Screen';
import { OnboardingBackground } from '@/components/OnboardingBackground';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/features/auth/AuthProvider';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '@/constants/legal';
import { supabase } from '@/lib/supabase';
import { colors, paperActionText, radius, space } from '@/theme/tokens';

WebBrowser.maybeCompleteAuthSession();

const AUTH_CALLBACK_URL = 'jello://auth/callback';

// Onboarding step 2: authentication (Apple / Google, unchanged providers).
export default function SignInScreen() {
  const { returnTo, mode } = useLocalSearchParams<{ returnTo?: string; mode?: string }>();
  const returning = mode === 'returning';
  const destination = returnTo?.startsWith('/invite/') ? returnTo : '/(tabs)';
  const { session } = useAuth();
  const [busy, setBusy] = useState(false);
  if (session) return <Redirect href={destination as never} />;

  const apple = async () => {
    if (!supabase || busy) return;
    setBusy(true);
    try {
      const rawNonce = Crypto.randomUUID();
      const nonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce,
      });
      if (!credential.identityToken) throw new Error('Apple did not return an identity token.');
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'apple',
        token: credential.identityToken,
        nonce: rawNonce,
      });
      if (error) throw error;
      const fullName = [
        credential.fullName?.givenName,
        credential.fullName?.middleName,
        credential.fullName?.familyName,
      ]
        .filter(Boolean)
        .join(' ');
      if (fullName) {
        await supabase.auth.updateUser({
          data: {
            full_name: fullName,
            given_name: credential.fullName?.givenName,
            family_name: credential.fullName?.familyName,
          },
        });
      }
      router.replace(destination as never);
    } catch (error) {
      if ((error as { code?: string }).code !== 'ERR_REQUEST_CANCELED') {
        Alert.alert('Sign in failed', error instanceof Error ? error.message : 'Try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    if (!supabase || busy) return;
    setBusy(true);
    try {
      const redirectTo = AUTH_CALLBACK_URL;
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: { access_type: 'offline', prompt: 'consent' },
        },
      });
      if (error) throw error;
      if (!data.url) throw new Error('Google did not return an authorization URL.');
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type === 'cancel' || result.type === 'dismiss') return;
      if (result.type !== 'success') throw new Error('Google sign in did not return to Jello.');
      const callback = new URL(result.url);
      if (
        callback.protocol !== 'jello:' ||
        callback.hostname !== 'auth' ||
        callback.pathname !== '/callback'
      )
        throw new Error('Google returned an invalid callback.');
      const query = new URLSearchParams(callback.search);
      const fragment = new URLSearchParams(callback.hash.replace(/^#/, ''));
      const authCode = query.get('code');
      if (authCode) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(authCode);
        if (exchangeError) throw exchangeError;
      } else {
        const accessToken = fragment.get('access_token');
        const refreshToken = fragment.get('refresh_token');
        if (!accessToken || !refreshToken)
          throw new Error(fragment.get('error_description') ?? 'Google did not return a session.');
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (sessionError) throw sessionError;
      }
      router.replace(destination as never);
    } catch (error) {
      Alert.alert('Google sign in failed', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen background={<OnboardingBackground />}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.scrollContent}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={10}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/auth/welcome'))} style={styles.back}>
          <Text style={styles.backText}>‹ Back</Text>
        </Pressable>
        <Image
          source={require('../../../assets/images/jello-white-logo.png')}
          style={styles.logo}
          contentFit="contain"
          accessibilityLabel="Jello"
        />
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={styles.title}>
            {returning ? 'Welcome back.' : 'Create your account.'}
          </Text>
          <Text style={styles.subtitle}>
            {returning ? 'Sign in with the account you used before.' : 'Use Apple or Google. It takes a few seconds.'}
          </Text>
        </View>
        <View style={styles.actions}>
          {Platform.OS === 'ios' ? (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={31}
              style={styles.apple}
              onPress={apple}
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={google}
            style={styles.googleButton}
          >
            <Text style={styles.googleMark}>G</Text>
            <Text style={styles.googleText}>Continue with Google</Text>
          </Pressable>
        </View>
        <View style={styles.legal}>
          <Link href={PRIVACY_POLICY_URL} style={styles.authMode}>
            Privacy policy
          </Link>
          <Link href={TERMS_OF_SERVICE_URL} style={styles.authMode}>
            Terms of service
          </Link>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: space.lg,
    paddingBottom: space.xl,
  },
  scrollContent: { flexGrow: 1, paddingTop: 16, width: '100%', maxWidth: 440, alignSelf: 'center' },
  logo: {
    width: '86%',
    maxWidth: 320,
    aspectRatio: 3,
    alignSelf: 'center',
    marginTop: 28,
    marginBottom: 24,
  },
  copy: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 40,
  },
  title: {
    ...paperActionText,
    color: colors.text,
    fontSize: 44,
    lineHeight: 46,
    letterSpacing: -2.2,
  },
  subtitle: { color: colors.text, fontSize: 16, lineHeight: 23, maxWidth: 310 },
  actions: { paddingTop: space.lg, paddingBottom: 8, gap: 12 },
  apple: { height: 62, width: '100%' },
  googleButton: {
    height: 62,
    borderRadius: radius.pill,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  googleMark: { color: '#FFFFFF', fontSize: 20, fontWeight: '900' },
  googleText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  authMode: {
    color: colors.text,
    textAlign: 'center',
    minHeight: 44,
    paddingVertical: 12,
    textDecorationLine: 'underline',
  },
  back: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  backText: { color: colors.text, fontSize: 17, fontWeight: '600' },
  legal: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16 },
});
