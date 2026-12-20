import { Redirect, router, type Href } from 'expo-router';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Fragment, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { GlassCapsule } from '@/components/GlassCapsule';
import { tabActionSize } from '@/components/MainTabHeader';
import { TERMS_OF_SERVICE_URL } from '@/constants/legal';
import { useAuth } from '@/features/auth/AuthProvider';
import { getAvatarUrl, uploadAvatar } from '@/features/jello/api';
import { colors, space } from '@/theme/tokens';

type Row = {
  label: string;
  icon: SymbolViewProps['name'];
  tint: string;
  onPress: () => void;
  external?: boolean;
  danger?: boolean;
};

// iOS Settings-style groups: one colorful rounded-square icon per row, white glyph.
function Group({ title, rows }: { title?: string; rows: Row[] }) {
  return (
    <View style={styles.groupWrap}>
      {title && <Text accessibilityRole="header" style={styles.groupTitle}>{title}</Text>}
      <View style={styles.card}>
        <GlassCapsule radius={26} />
        {rows.map((row, index) => (
          <Fragment key={row.label}>
            {index > 0 && <View style={styles.separator} />}
            <Pressable accessibilityRole={row.external ? 'link' : 'button'} accessibilityLabel={row.label}
              onPress={row.onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <View style={[styles.icon, { backgroundColor: row.tint }]}>
                <SymbolView name={row.icon} tintColor="#FFFFFF" size={18} weight="semibold" />
              </View>
              <Text style={[styles.rowText, row.danger && styles.danger]}>{row.label}</Text>
              <SymbolView name={row.external ? 'arrow.up.right' : 'chevron.right'} tintColor="#FFFFFF66" size={14} weight="semibold" />
            </Pressable>
          </Fragment>
        ))}
      </View>
    </View>
  );
}

export default function ProfileScreen() {
  const { session, loading, profile, refreshProfile, signOut } = useAuth();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (profile?.avatar_path) void getAvatarUrl(profile.avatar_path).then(setAvatarUrl).catch(() => undefined);
  }, [profile?.avatar_path]);

  const choosePhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    const asset = result.assets?.[0];
    if (result.canceled || !asset) return;
    setUploading(true);
    try {
      const path = await uploadAvatar(asset.uri);
      setAvatarUrl(asset.uri);
      await refreshProfile();
      if (!path) throw new Error('Profile photo was not saved.');
    } catch (error) {
      Alert.alert('Photo not updated', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setUploading(false);
    }
  };

  if (loading) return null;
  if (!session) return <Redirect href="/auth/welcome" />;

  const go = (route: Href) => () => router.push(route);
  const editProfile = () => router.push({ pathname: '/onboarding/profile', params: { mode: 'edit' } });
  const confirmSignOut = () => Alert.alert('Sign out?', undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
  ]);

  return (
    <Screen>
      {/* Same spot and size as the back button on Friends and the profile circle. */}
      <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={6}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={styles.back}>
        <GlassCapsule interactive />
        <SymbolView name="chevron.left" tintColor="#FFFFFF" size={18} weight="semibold" />
      </Pressable>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={styles.title}>Settings</Text>
        </View>

        <View style={styles.card}>
          <GlassCapsule radius={26} />
          <View style={styles.profileRow}>
            <Pressable onPress={() => void choosePhoto()} disabled={uploading} accessibilityLabel="Change profile photo" style={styles.avatar}>
              {avatarUrl
                ? <Image source={{ uri: avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
                : <Text style={styles.avatarText}>{profile?.display_name?.[0]?.toUpperCase() ?? 'J'}</Text>}
              {uploading && <View style={styles.uploading}><ActivityIndicator color="#FFFFFF" /></View>}
            </Pressable>
            <View style={styles.profileCopy}>
              <Text numberOfLines={1} style={styles.name}>{profile?.display_name ?? 'Your Jello'}</Text>
              <Text numberOfLines={1} style={styles.handle}>@{profile?.username ?? 'choose_a_username'}</Text>
            </View>
          </View>
          <View style={styles.fullSeparator} />
          <Pressable accessibilityRole="button" onPress={editProfile} style={({ pressed }) => [styles.editRow, pressed && styles.pressed]}>
            <Text style={styles.rowText}>Edit Profile</Text>
            <SymbolView name="chevron.right" tintColor="#FFFFFF66" size={14} weight="semibold" />
          </Pressable>
        </View>

        <Group title="Friends" rows={[
          { label: 'Friends', icon: 'person.2.fill', tint: '#0A84FF', onPress: go('/friends') },
          { label: 'Blocked people', icon: 'hand.raised.fill', tint: '#8E8E93', onPress: go('/settings/blocked') },
        ]} />
        <Group title="Preferences" rows={[
          { label: 'Notifications', icon: 'bell.fill', tint: '#FF3B30', onPress: go('/settings/notifications') },
          { label: 'Permissions', icon: 'lock.shield.fill', tint: '#FF9F0A', onPress: go('/settings/permissions') },
          { label: 'Privacy and safety', icon: 'checkmark.shield.fill', tint: '#34C759', onPress: go('/settings/privacy') },
        ]} />
        <Group title="Resources" rows={[
          { label: 'Contact Support', icon: 'envelope.fill', tint: '#5E5CE6', onPress: go('/support') },
          { label: 'Terms of Service', icon: 'doc.text.fill', tint: '#FF9F0A', external: true, onPress: () => void Linking.openURL(TERMS_OF_SERVICE_URL) },
        ]} />
        <Group rows={[
          { label: 'Sign Out', icon: 'rectangle.portrait.and.arrow.right', tint: '#FF453A', onPress: confirmSignOut },
          { label: 'Delete Account', icon: 'trash.fill', tint: '#3A3A3C', danger: true, onPress: go('/settings/delete-account') },
        ]} />
        <Text style={styles.version}>Jello Thread · Development build</Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, paddingBottom: 140, gap: 8 },
  back: { position: 'absolute', left: space.md, top: 12, zIndex: 10, width: tabActionSize, height: tabActionSize, borderRadius: tabActionSize / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  titleRow: { height: tabActionSize, marginTop: 12, marginBottom: 16, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#FFFFFF', fontSize: 22, fontWeight: '700', textAlign: 'center' },
  // Glass cards, each a single pane: rows sit on the glass, separators are hairlines.
  card: { borderRadius: 26, overflow: 'hidden', borderCurve: 'continuous' },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.apricot, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarText: { color: '#FFFFFF', fontSize: 26, fontWeight: '800' },
  uploading: { ...StyleSheet.absoluteFill, backgroundColor: '#00000088', alignItems: 'center', justifyContent: 'center' },
  profileCopy: { flex: 1 },
  name: { color: '#FFFFFF', fontSize: 21, fontWeight: '700' },
  handle: { color: '#FFFFFF99', fontSize: 15, marginTop: 2 },
  fullSeparator: { height: StyleSheet.hairlineWidth, backgroundColor: '#FFFFFF26', marginLeft: 16 },
  editRow: { minHeight: 54, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  groupWrap: { marginTop: 18 },
  groupTitle: { color: '#FFFFFF99', fontSize: 20, fontWeight: '700', marginBottom: 10, marginLeft: 4 },
  row: { minHeight: 58, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderCurve: 'continuous' },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: '#FFFFFF26', marginLeft: 64 },
  rowText: { color: '#FFFFFF', fontSize: 17, flex: 1 },
  danger: { color: '#FF6961' },
  pressed: { opacity: 0.6 },
  version: { color: '#FFFFFF66', textAlign: 'center', fontSize: 12, marginTop: space.lg },
});
