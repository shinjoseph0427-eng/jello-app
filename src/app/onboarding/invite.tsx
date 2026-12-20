import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import * as Contacts from 'expo-contacts/legacy';
import * as Haptics from 'expo-haptics';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AmbientBackground } from '@/components/AmbientBackground';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/features/auth/AuthProvider';
import { personalInviteUrl } from '@/features/invites/shareInvite';

// Onboarding step: invite up to five close people straight from Contacts.
// Contacts stay on the device; tapping Invite opens Messages with a personal Jello invite link.
const SLOT_COUNT = 5;
const GLASS_TINT = 'rgba(23, 23, 23, 0.88)'; // ink tint over Apple Liquid Glass
const liquidGlass = Platform.OS === 'ios' && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
const INK = '#171717';
const BG = '#FAF9F6';

type Invited = { id: string; name: string; image?: string };

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || '?';

export default function InviteOnboardingScreen() {
  const { profile } = useAuth();
  const [status, setStatus] = useState<'checking' | 'granted' | 'denied'>('checking');
  const [contacts, setContacts] = useState<Contacts.ExistingContact[]>([]);
  const [query, setQuery] = useState('');
  const [invited, setInvited] = useState<Invited[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadContacts = async () => {
    const response = await Contacts.getContactsAsync({
      fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Image],
      sort: Contacts.SortTypes.FirstName,
    });
    setContacts(response.data.filter((c) => Boolean(c.name) && Boolean(c.phoneNumbers?.length)));
  };

  useEffect(() => {
    void (async () => {
      try {
        const current = await Contacts.getPermissionsAsync();
        const permission = current.granted || !current.canAskAgain ? current : await Contacts.requestPermissionsAsync();
        if (permission.granted) {
          await loadContacts();
          setStatus('granted');
        } else setStatus('denied');
      } catch {
        setStatus('denied');
      }
    })();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? contacts.filter((c) => c.name.toLowerCase().includes(q)) : contacts;
  }, [contacts, query]);

  const invitedIds = useMemo(() => new Set(invited.map((p) => p.id)), [invited]);
  const left = SLOT_COUNT - invited.length;

  const inviteText = async () => {
    return `Join me on Jello. Tap once to add ${profile?.display_name ?? 'me'}: ${await personalInviteUrl()}`;
  };

  const invite = async (contact: Contacts.ExistingContact) => {
    if (busyId || invitedIds.has(contact.id) || left <= 0) return;
    setBusyId(contact.id);
    try {
      const text = await inviteText();
      const number = contact.phoneNumbers?.[0]?.number?.replace(/[^+\d]/g, '');
      const separator = Platform.OS === 'ios' ? '&' : '?';
      try {
        await Linking.openURL(`sms:${number ?? ''}${separator}body=${encodeURIComponent(text)}`);
      } catch {
        await Share.share({ message: text });
      }
      setInvited((current) => [...current, { id: contact.id, name: contact.name, image: contact.image?.uri }]);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (error) {
      Alert.alert('Invite unavailable', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const shareLink = async () => {
    try {
      await Share.share({ message: await inviteText() });
    } catch (error) {
      Alert.alert('Invite unavailable', error instanceof Error ? error.message : 'Try again.');
    }
  };

  const next = () => (router.canGoBack() ? router.back() : router.replace('/onboarding/connect'));

  const subtitle =
    invited.length === 0
      ? 'Jello is better with your people.'
      : left > 0
        ? `${left} ${left === 1 ? 'invite' : 'invites'} left. Who’s next?`
        : 'All five invited. Nice!';

  const header = (
    <View>
      <Text accessibilityRole="header" style={styles.title}>
        Invite your <Text style={styles.accent}>5 closest people</Text>
      </Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.slots}>
        {Array.from({ length: SLOT_COUNT }, (_, i) => {
          const person = invited[i];
          return (
            <View key={i} style={styles.slot} accessibilityLabel={person ? `Invited ${person.name}` : 'Empty invite spot'}>
              {person ? (
                <View style={[styles.slotCircle, styles.slotFilled]}>
                  {person.image
                    ? <Image source={person.image} style={styles.slotImage} />
                    : <Text style={styles.slotInitials}>{initials(person.name)}</Text>}
                </View>
              ) : (
                <View style={[styles.slotCircle, styles.slotEmpty]} />
              )}
              <Text numberOfLines={2} style={[styles.slotLabel, !person && styles.slotLabelEmpty]}>
                {person ? person.name : 'Not invited\nyet'}
              </Text>
            </View>
          );
        })}
      </ScrollView>
      {status === 'granted' && (
        <View style={styles.search}>
          <SymbolView name="magnifyingglass" tintColor="#6F6C67" size={18} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search your contacts"
            placeholderTextColor="#8A8780"
            style={styles.searchInput}
            autoCorrect={false}
          />
        </View>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <AmbientBackground />
      <Stack.Screen options={{ gestureEnabled: false, contentStyle: { backgroundColor: BG } }} />
      <View style={styles.topBar}>
        <Pressable accessibilityRole="button" hitSlop={12} onPress={next}>
          <Text style={styles.skip}>Skip</Text>
        </Pressable>
      </View>

      {status === 'checking' ? (
        <>{header}<ActivityIndicator color={INK} style={{ marginTop: 32 }} /></>
      ) : status === 'denied' ? (
        <View style={{ flex: 1 }}>
          {header}
          <View style={styles.denied}>
            <Text style={styles.deniedText}>
              Allow Contacts to pick friends here, or send your invite link in any app.
            </Text>
            <Pressable accessibilityRole="button" onPress={() => void shareLink()} style={styles.secondaryButton}>
              <GlassCapsule interactive tintColor={INK_GLASS} />
              <Text style={styles.secondaryText}>Share invite link</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} hitSlop={8}>
              <Text style={styles.settingsLink}>Open Settings</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          initialNumToRender={14}
          ListEmptyComponent={<Text style={styles.empty}>No contacts found.</Text>}
          renderItem={({ item }) => {
            const done = invitedIds.has(item.id);
            const disabled = done || left <= 0 || busyId !== null;
            return (
              <View style={styles.row}>
                <View style={styles.avatar}>
                  {item.image?.uri
                    ? <Image source={item.image.uri} style={styles.avatarImage} />
                    : <Text style={styles.avatarText}>{initials(item.name)}</Text>}
                </View>
                <View style={styles.rowCopy}>
                  <Text numberOfLines={1} style={styles.name}>{item.name}</Text>
                  <Text numberOfLines={1} style={styles.detail}>{item.phoneNumbers?.[0]?.number}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={done ? `${item.name} invited` : `Invite ${item.name}`}
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => void invite(item)}
                  style={({ pressed }) => [
                    styles.inviteButton,
                    !liquidGlass && !done && styles.inviteFallback,
                    done && styles.inviteDone,
                    !done && left <= 0 && styles.inviteOff,
                    pressed && styles.pressed,
                  ]}
                >
                  {!done && liquidGlass && (
                    <GlassView
                      pointerEvents="none"
                      glassEffectStyle="regular"
                      tintColor={GLASS_TINT}
                      colorScheme="dark"
                      isInteractive
                      style={styles.inviteGlass}
                    />
                  )}
                  {busyId === item.id
                    ? <ActivityIndicator color="#FFFFFF" />
                    : <Text style={[styles.inviteText, done && styles.inviteDoneText]}>{done ? 'Invited' : '+ Invite'}</Text>}
                </Pressable>
              </View>
            );
          }}
        />
      )}

      <Pressable
        accessibilityRole="button"
        onPress={next}
        style={({ pressed }) => [styles.continue, invited.length > 0 && styles.continueOn, pressed && styles.pressed]}
      >
        <Text style={[styles.continueText, invited.length > 0 && styles.continueTextOn]}>Continue  →</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  topBar: { height: 44, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 20 },
  skip: { color: '#6F6C67', fontSize: 16, fontWeight: '600' },
  title: { color: INK, fontSize: 30, lineHeight: 36, fontWeight: '700', textAlign: 'center', paddingHorizontal: 24, marginTop: 8 },
  accent: { color: INK },
  subtitle: { color: '#6F6C67', fontSize: 17, textAlign: 'center', marginTop: 10 },
  slots: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 8, gap: 16 },
  slot: { width: 86, alignItems: 'center', gap: 10 },
  slotCircle: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  slotEmpty: { borderWidth: 2.5, borderStyle: 'dashed', borderColor: '#C9C5BE' },
  slotFilled: { borderWidth: 2, borderColor: INK, backgroundColor: '#EEECE7' },
  slotImage: { width: '100%', height: '100%' },
  slotInitials: { color: INK, fontSize: 24, fontWeight: '800' },
  slotLabel: { color: INK, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  slotLabelEmpty: { color: '#8A8780', fontWeight: '600' },
  search: { height: 50, marginHorizontal: 20, marginTop: 22, marginBottom: 8, borderRadius: 25, backgroundColor: '#EEECE7', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 10 },
  searchInput: { flex: 1, height: '100%', color: INK, fontSize: 16 },
  list: { paddingBottom: 110 },
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, gap: 14 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#EEECE7', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { color: INK, fontSize: 18, fontWeight: '700' },
  rowCopy: { flex: 1 },
  name: { color: INK, fontSize: 17, fontWeight: '600' },
  detail: { color: '#6F6C67', fontSize: 14, marginTop: 2 },
  inviteButton: { minWidth: 100, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, overflow: 'hidden' },
  inviteGlass: { ...StyleSheet.absoluteFill, borderRadius: 21 },
  // Pre-iOS 26 fallback: solid ink.
  inviteFallback: { backgroundColor: INK },
  inviteDone: { backgroundColor: '#EEECE7' },
  inviteOff: { opacity: 0.35 },
  inviteText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  inviteDoneText: { color: '#6F6C67' },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
  empty: { color: '#6F6C67', textAlign: 'center', marginTop: 24 },
  denied: { paddingHorizontal: 28, paddingTop: 28, alignItems: 'center', gap: 16 },
  deniedText: { color: '#6F6C67', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  secondaryButton: { height: 48, paddingHorizontal: 22, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  settingsLink: { color: '#6F6C67', fontSize: 15, fontWeight: '600' },
  continue: { position: 'absolute', left: 20, right: 20, bottom: 34, height: 58, borderRadius: 29, backgroundColor: '#EEECE7', alignItems: 'center', justifyContent: 'center' },
  continueOn: { backgroundColor: INK },
  continueText: { color: '#8A8780', fontSize: 18, fontWeight: '800' },
  continueTextOn: { color: '#FFFFFF' },
});
