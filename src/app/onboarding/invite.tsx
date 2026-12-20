import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import * as Contacts from 'expo-contacts/legacy';
import * as Haptics from 'expo-haptics';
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
import { Screen } from '@/components/Screen';
import { colors } from '@/theme/tokens';
import { useAuth } from '@/features/auth/AuthProvider';
import { personalInviteUrl } from '@/features/invites/shareInvite';
import { addInviteSlot, INVITE_SLOTS, useInviteSlots } from '@/features/onboarding/inviteSlots';
import { track } from '@/lib/analytics';

// Onboarding step: invite up to five close people straight from Contacts.
// Contacts stay on the device; tapping Invite opens Messages with a personal Jello invite link.
const SLOT_COUNT = INVITE_SLOTS;
const INK = colors.text;
const SOFT = '#FFFFFF1A';

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || '?';

export default function InviteOnboardingScreen() {
  const { profile } = useAuth();
  // 'ask' = not asked yet: explain first, and only the button shows the iOS prompt.
  const [status, setStatus] = useState<'checking' | 'ask' | 'granted' | 'denied'>('checking');
  const [contacts, setContacts] = useState<Contacts.ExistingContact[]>([]);
  const [query, setQuery] = useState('');
  const invited = useInviteSlots();
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadContacts = async () => {
    const response = await Contacts.getContactsAsync({
      fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Image],
      sort: Contacts.SortTypes.FirstName,
    });
    // Closest people first: contacts you saved a photo for are usually the ones you text most.
    const usable = response.data.filter((c) => Boolean(c.name) && Boolean(c.phoneNumbers?.length));
    setContacts([...usable.filter((c) => c.imageAvailable || c.image?.uri), ...usable.filter((c) => !(c.imageAvailable || c.image?.uri))]);
  };

  useEffect(() => {
    void (async () => {
      try {
        const current = await Contacts.getPermissionsAsync();
        if (current.granted) {
          await loadContacts();
          setStatus('granted');
        } else setStatus(current.canAskAgain ? 'ask' : 'denied');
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

  const allowContacts = async () => {
    try {
      const permission = await Contacts.requestPermissionsAsync();
      if (permission.granted) { await loadContacts(); setStatus('granted'); }
      else setStatus('denied');
    } catch { setStatus('denied'); }
  };

  // A 1:1 text that names them converts far better than a generic share: it reads like you wrote it.
  const inviteText = async (firstName?: string) => {
    const hi = firstName ? `${firstName}!! ` : '';
    return `${hi}i saved you a spot on my jello 👀 3 sec videos with just us. tap to add me (${profile?.display_name ?? 'me'}): ${await personalInviteUrl()}`;
  };

  const invite = async (contact: Contacts.ExistingContact) => {
    if (busyId || invitedIds.has(contact.id) || left <= 0) return;
    setBusyId(contact.id);
    try {
      const text = await inviteText(contact.firstName ?? contact.name.split(' ')[0]);
      const number = contact.phoneNumbers?.[0]?.number?.replace(/[^+\d]/g, '');
      const separator = Platform.OS === 'ios' ? '&' : '?';
      try {
        await Linking.openURL(`sms:${number ?? ''}${separator}body=${encodeURIComponent(text)}`);
      } catch {
        await Share.share({ message: text });
      }
      addInviteSlot({ id: contact.id, name: contact.name, image: contact.image?.uri });
      track('invite_shared', { source: 'onboarding_contacts' });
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
          <SymbolView name="magnifyingglass" tintColor={colors.secondary} size={18} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search your contacts"
            placeholderTextColor={colors.secondary}
            style={styles.searchInput}
            autoCorrect={false}
          />
        </View>
      )}
    </View>
  );

  return (
    <Screen>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <View style={styles.topBar}>
        <Pressable accessibilityRole="button" hitSlop={12} onPress={next}>
          <Text style={styles.skip}>Skip</Text>
        </Pressable>
      </View>

      {status === 'checking' ? (
        <>{header}<ActivityIndicator color={INK} style={{ marginTop: 32 }} /></>
      ) : status === 'ask' ? (
        <View style={{ flex: 1 }}>
          {header}
          <View style={styles.denied}>
            <Text style={styles.deniedText}>
              Pick your people from Contacts and text them a personal invite. Your contacts stay on this phone and are never uploaded.
            </Text>
            <Pressable accessibilityRole="button" onPress={() => void allowContacts()} style={styles.secondaryButton}>
              <GlassCapsule interactive tintColor={INK_GLASS} />
              <Text style={styles.secondaryText}>Choose from Contacts</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void shareLink()} hitSlop={8}>
              <Text style={styles.settingsLink}>Share invite link instead</Text>
            </Pressable>
          </View>
        </View>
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
                    !done && styles.inviteFallback,
                    done && styles.inviteDone,
                    !done && left <= 0 && styles.inviteOff,
                    pressed && styles.pressed,
                  ]}
                >
                  {!done && <GlassCapsule interactive tintColor={INK_GLASS} radius={21} />}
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
        <GlassCapsule interactive clear />
        <Text style={[styles.continueText, invited.length > 0 && styles.continueTextOn]}>Continue  →</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topBar: { height: 44, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 20 },
  skip: { color: colors.secondary, fontSize: 16, fontWeight: '600' },
  title: { color: INK, fontSize: 30, lineHeight: 36, fontWeight: '700', textAlign: 'center', paddingHorizontal: 24, marginTop: 8 },
  accent: { color: INK },
  subtitle: { color: colors.secondary, fontSize: 17, textAlign: 'center', marginTop: 10 },
  slots: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 8, gap: 16 },
  slot: { width: 86, alignItems: 'center', gap: 10 },
  slotCircle: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  slotEmpty: { borderWidth: 2.5, borderStyle: 'dashed', borderColor: '#FFFFFF59' },
  slotFilled: { borderWidth: 2, borderColor: INK, backgroundColor: SOFT },
  slotImage: { width: '100%', height: '100%' },
  slotInitials: { color: INK, fontSize: 24, fontWeight: '800' },
  slotLabel: { color: INK, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  slotLabelEmpty: { color: colors.secondary, fontWeight: '600' },
  search: { height: 50, marginHorizontal: 20, marginTop: 22, marginBottom: 8, borderRadius: 25, backgroundColor: SOFT, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 10 },
  searchInput: { flex: 1, height: '100%', color: INK, fontSize: 16 },
  list: { paddingBottom: 110 },
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, gap: 14 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: SOFT, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { color: INK, fontSize: 18, fontWeight: '700' },
  rowCopy: { flex: 1 },
  name: { color: INK, fontSize: 17, fontWeight: '600' },
  detail: { color: colors.secondary, fontSize: 14, marginTop: 2 },
  inviteButton: { minWidth: 100, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, overflow: 'hidden' },
  inviteGlass: { ...StyleSheet.absoluteFill, borderRadius: 21 },
  // Pre-iOS 26 fallback: solid ink.
  inviteFallback: { backgroundColor: SOFT },
  inviteDone: { backgroundColor: SOFT },
  inviteOff: { opacity: 0.35 },
  inviteText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  inviteDoneText: { color: colors.secondary },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
  empty: { color: colors.secondary, textAlign: 'center', marginTop: 24 },
  denied: { paddingHorizontal: 28, paddingTop: 28, alignItems: 'center', gap: 16 },
  deniedText: { color: colors.secondary, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  secondaryButton: { height: 48, paddingHorizontal: 22, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  settingsLink: { color: colors.secondary, fontSize: 15, fontWeight: '600' },
  continue: { position: 'absolute', left: 20, right: 20, bottom: 34, height: 58, borderRadius: 29, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  continueOn: {},
  continueText: { color: colors.text, opacity: 0.6, fontSize: 18, fontWeight: '800' },
  continueTextOn: { opacity: 1 },
});
