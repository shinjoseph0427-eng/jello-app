import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { getAvatarUrl, setProfileIdentity, uploadAvatar } from '@/features/jello/api';
import { colors, radius, space, paperActionText, paperActionSurface } from '@/theme/tokens';

export default function ProfileOnboardingScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const editing = mode === 'edit';
  const { session, profile, refreshProfile } = useAuth();
  const [displayName, setDisplayName] = useState(
    () => profile?.display_name ?? session?.user.user_metadata.full_name ?? '',
  );
  const [username, setUsername] = useState(() =>
    profile?.username_completed ? profile.username : '',
  );
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [pendingAvatarUri, setPendingAvatarUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!profile?.avatar_path) return;
    void getAvatarUrl(profile.avatar_path)
      .then(setAvatarUrl)
      .catch(() => undefined);
  }, [profile?.avatar_path]);
  const cleanUsername = username
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 24);
  const valid =
    cleanUsername.length >= 3 && displayName.trim().length >= 1 && displayName.trim().length <= 50;
  const choosePhoto = async () => {
    if (busy) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.82,
    });
    const asset = result.assets?.[0];
    if (!result.canceled && asset) setPendingAvatarUri(asset.uri);
  };
  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      if (pendingAvatarUri) await uploadAvatar(pendingAvatarUri);
      await setProfileIdentity(cleanUsername, displayName.trim());
      await refreshProfile();
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (editing) router.back();
      else router.replace('/onboarding/notifications');
    } catch (error) {
      Alert.alert(
        'Could not save profile',
        error instanceof Error ? error.message : 'Try another username.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.screen}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            {editing ? (
              <Pressable
                onPress={() => router.back()}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Close profile editor"
              >
                <Text style={styles.close}>×</Text>
              </Pressable>
            ) : (
              <View style={styles.closeSpace} />
            )}
            <Text style={styles.mark}>{editing ? 'Edit profile' : 'Your profile'}</Text>
            <View style={styles.closeSpace} />
          </View>
          <View style={styles.content}>
            {
              <Pressable
                onPress={() => void choosePhoto()}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={editing ? 'Change profile photo' : 'Add optional profile photo'}
                style={styles.avatarEditor}
              >
                {pendingAvatarUri || avatarUrl ? (
                  <Image
                    source={{ uri: pendingAvatarUri ?? avatarUrl ?? '' }}
                    style={styles.avatarImage}
                    contentFit="cover"
                  />
                ) : (
                  <Text style={styles.avatarInitial}>
                    {displayName.trim()[0]?.toUpperCase() ?? 'J'}
                  </Text>
                )}
                <View style={styles.cameraBadge}>
                  <SymbolView name="camera.fill" tintColor="#19171D" size={15} />
                </View>
              </Pressable>
            }
            <Text accessibilityRole="header" style={styles.title}>
              {editing ? 'Your Jello identity' : 'What should friends call you?'}
            </Text>
            <Text style={styles.subtitle}>
              Friends can only find you with your exact username. You can change it later.
            </Text>
            <View style={styles.fields}>
              <Text style={styles.label}>Display name</Text>
              <TextInput
                value={displayName}
                accessibilityLabel="Display name"
                onChangeText={(value) => setDisplayName(value.slice(0, 50))}
                textContentType="name"
                autoCapitalize="words"
                placeholder="Your name"
                keyboardAppearance="dark"
                placeholderTextColor={colors.secondary}
                style={styles.input}
              />
              <Text style={styles.label}>Username</Text>
              <View style={styles.usernameField}>
                <Text style={styles.at}>@</Text>
                <TextInput
                  value={cleanUsername}
                  accessibilityLabel="Username"
                  onChangeText={setUsername}
                  textContentType="username"
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="username"
                  keyboardAppearance="dark"
                  placeholderTextColor={colors.secondary}
                  style={styles.usernameInput}
                />
              </View>
              <Text style={styles.help}>3–24 characters · letters, numbers, and underscores</Text>
            </View>
          </View>
          {!editing && (
            // Asked once here so Threads never interrupt with consent prompts later.
            <Text style={styles.consent}>
              By continuing, you agree that in a Thread everyone who joins, including people you may not know, can watch your clips,
              and that your clips can appear in Thread videos participants save or share. Long-press any of your clips to change that.
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            disabled={!valid || busy}
            onPress={() => void save()}
            style={({ pressed }) => [
              styles.button,
              (!valid || busy) && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.buttonText}>
              {busy ? 'Saving…' : editing ? 'Save changes' : 'Continue'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    paddingBottom: 16,
  },
  screen: {
    flex: 1,
    paddingHorizontal: space.lg,
    paddingBottom: 30,
  },
  header: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  close: { color: colors.text, fontSize: 34, fontWeight: '300' },
  closeSpace: { width: 24 },
  mark: { color: colors.text, fontSize: 17, fontWeight: '800' },
  content: { flex: 1, justifyContent: 'center', paddingVertical: 24 },
  avatarEditor: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignSelf: 'center',
    marginBottom: 24,
    backgroundColor: colors.apricot,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: { width: 96, height: 96, borderRadius: 48 },
  avatarInitial: { color: '#FFFFFF', fontSize: 38, fontWeight: '900' },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.apricot,
    borderWidth: 3,
    borderColor: colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: colors.text,
    fontSize: 32,
    lineHeight: 37,
    fontWeight: '800',
    letterSpacing: -0.9,
    textAlign: 'center',
  },
  subtitle: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 10,
    paddingHorizontal: 12,
  },
  fields: { marginTop: 34, gap: 8 },
  label: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 8 },
  input: {
    height: 54,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
    color: colors.text,
    fontSize: 17,
  },
  usernameField: {
    height: 54,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  at: { color: colors.text, fontSize: 17, fontWeight: '700' },
  usernameInput: {
    flex: 1,
    height: '100%',
    color: colors.text,
    fontSize: 17,
    paddingHorizontal: 3,
  },
  help: { color: colors.text, fontSize: 13 },
  consent: { color: colors.secondary, fontSize: 12, lineHeight: 17, marginBottom: 12 },
  button: {
    height: 56,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    ...paperActionSurface,
  },
  buttonText: { ...paperActionText, color: '#FFFFFF', fontSize: 17 },
  disabled: { opacity: 0.35 },
  pressed: { transform: [{ scale: 0.99 }] },
});
