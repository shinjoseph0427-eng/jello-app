import * as Contacts from 'expo-contacts/legacy';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useReducedMotion } from 'react-native-reanimated';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActionSheetIOS,
  Alert,
  Clipboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { TranslucentCard } from '@/components/TranslucentCard';
import { GlassCapsule } from '@/components/GlassCapsule';
import { Screen } from '@/components/Screen';
import { FloatingProfileCircle, tabActionSize } from '@/components/MainTabHeader';
import { momentsQuery, useBlockUserAndRefreshMoments } from '@/features/jello/momentsQuery';
import { useAuth } from '@/features/auth/AuthProvider';
import { latestPhotoByPerson } from '@/features/jello/momentKinds';
import { personalInviteUrl } from '@/features/invites/shareInvite';
import { NUDGE_AFTER_MS, NudgeButton } from '@/components/NudgeButton';
import {
  getMyProfile,
  getAvatarUrl,
  listFriends,
  listIncomingRequests,
  notificationUnreadCount,
  removeFriend,
  respondFriendRequest,
  searchPeople,
  sendFriendRequest,
  type Friend,
  type IncomingRequest,
} from '@/features/jello/api';
import { colors, radius, space, paperActionText, paperActionSurface } from '@/theme/tokens';
import { AppTheme } from '@/theme/AppTheme';

const instagramIcon = require('../../../assets/images/friends-instagram.png');
const snapchatIcon = require('../../../assets/images/friends-snapchat.png');
const messagesIcon = require('../../../assets/images/friends-messages.png');
const sheetAccent = '#FFFFFF';
// The contacts sheet is a white card in every theme, so its text uses fixed dark ink.
const SHEET_INK = '#171717';
const SHEET_MUTED = '#6F6C67';
const avatarFont = Platform.select({ ios: 'ui-rounded', android: 'sans-serif', web: 'ui-rounded, Nunito, system-ui' });

export default function ChatScreen() {
  return <FriendsScreen />;
}

export function FriendsScreen({ discovery = false }: { discovery?: boolean }) {
  const reduceMotion = useReducedMotion();
  const blockUser = useBlockUserAndRefreshMoments();
  const params = useLocalSearchParams<{ username?: string }>();
  const [friends, setFriends] = useState<Friend[]>([]);
  const { session } = useAuth();
  const { data: allMoments } = useQuery(momentsQuery(session?.user.id));
  const latestPhotos = useMemo(() => latestPhotoByPerson(allMoments ?? []), [allMoments]);
  // Nudge is offered only for friends who haven't shared a photo with you recently.
  const nudgeAction = (person: Friend) => {
    const latest = latestPhotos.get(person.id);
    // eslint-disable-next-line react-hooks/purity
    return !latest || Date.now() - latest.takenAt > NUDGE_AFTER_MS ? <NudgeButton friend={person} /> : undefined;
  };
  const [requests, setRequests] = useState<IncomingRequest[]>([]);
  const [contacts, setContacts] = useState<Contacts.ExistingContact[]>([]);
  const [contactsGranted, setContactsGranted] = useState(false);
  const [contactLimit, setContactLimit] = useState(4);
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [me, setMe] = useState<Friend | null>(null);
  const [result, setResult] = useState<Friend | null>(null);
  const [query, setQuery] = useState(() => params.username ?? '');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadedPeople, setLoadedPeople] = useState(false);
  const [permissionSheet, setPermissionSheet] = useState(false);
  const [, setUnread] = useState(0);
  const handledInvite = useRef(false);
  const [inviteBusy, setInviteBusy] = useState(false);

  const loadContacts = useCallback(async () => {
    const response = await Contacts.getContactsAsync({
      fields: [Contacts.Fields.PhoneNumbers],
      sort: Contacts.SortTypes.FirstName,
    });
    setContacts(response.data.filter((contact) => Boolean(contact.name)));
  }, []);

  const refresh = useCallback(async () => {
    const requestsLoad = listIncomingRequests().then(setRequests).catch(() => undefined);
    const profileLoad = getMyProfile().then(setMe).catch(() => undefined);
    const unreadLoad = discovery ? Promise.resolve() : notificationUnreadCount().then(setUnread).catch(() => undefined);
    const contactsLoad = Platform.OS !== 'web' && (discovery || params.username)
      ? Contacts.getPermissionsAsync().then(async (permission) => {
          setContactsGranted(permission.granted);
          if (permission.granted) await loadContacts();
          else setContacts([]);
        }).catch(() => undefined)
      : Promise.resolve();
    try {
      setFriends(await listFriends());
      setLoadedPeople(true);
    } catch (error) {
      Alert.alert(
        'Friends unavailable',
        error instanceof Error ? error.message : 'Check your connection and try again.',
      );
    } finally {
      await Promise.all([requestsLoad, profileLoad, unreadLoad, contactsLoad]);
      setRefreshing(false);
    }
  }, [discovery, loadContacts, params.username]);

  const requestContacts = async () => {
    setPermissionSheet(false);
    const permission = await Contacts.requestPermissionsAsync();
    setContactsGranted(permission.granted);
    if (permission.granted) await loadContacts();
    else if (!permission.canAskAgain)
      Alert.alert(
        'Contacts are off',
        'Enable Contacts for Jello in iPhone Settings to find people you know.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => void Linking.openSettings() },
        ],
      );
  };

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const search = useCallback(
    async (value = query) => {
      const username = value.trim().replace(/^@/, '');
      if (username.length < 3) return;
      setBusy(true);
      setResult(null);
      try {
        const [person] = await searchPeople(username);
        setResult(person ?? null);
        if (!person) Alert.alert('No matching account', 'Check the Jello username and try again.');
      } catch (error) {
        Alert.alert('Search failed', error instanceof Error ? error.message : 'Try again.');
      } finally {
        setBusy(false);
      }
    },
    [query],
  );

  useEffect(() => {
    if (params.username && !handledInvite.current) {
      handledInvite.current = true;
      void search(params.username);
    }
  }, [params.username, search]);

  const add = async (person: Friend) => {
    setBusy(true);
    try {
      await sendFriendRequest(person.id);
      setSentIds((current) => [...current, person.id]);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (error) {
      Alert.alert('Request not sent', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const respond = async (request: IncomingRequest, accept: boolean) => {
    setBusy(true);
    try {
      await respondFriendRequest(request.request_id, accept);
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await refresh();
    } catch (error) {
      Alert.alert('Request not updated', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const makeInviteText = async () => {
    return `Join me on Jello. Tap once to add ${me?.display_name ?? 'your friend'}: ${await personalInviteUrl()}`;
  };
  const shareInviteText = async (text: string) => {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
      if (navigator.share) {
        try {
          await navigator.share({ text });
          return;
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') return;
        }
      }
      await navigator.clipboard.writeText(text);
      Alert.alert('Invite link copied', 'Paste it into a chat to invite a friend.');
      return;
    }
    await Share.share({ message: text });
  };
  const runInvite = async (handoff: (text: string) => Promise<void>) => {
    if (inviteBusy) return;
    setInviteBusy(true);
    try {
      await handoff(await makeInviteText());
    } catch (error) {
      Alert.alert('Invite unavailable', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setInviteBusy(false);
    }
  };
  const share = () => runInvite(shareInviteText);
  const openSocial = (app: 'instagram' | 'snapchat') => runInvite(async (text) => {
      const website = app === 'instagram' ? 'https://www.instagram.com/direct/inbox/' : 'https://web.snapchat.com/';
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(text);
        await Linking.openURL(website);
        return;
      }
      Clipboard.setString(text);
      await Linking.openURL(`${app}://`).catch(() => Linking.openURL(website));
  });
  const message = () => runInvite(async (text) => {
    try {
      if (Platform.OS === 'web') return await shareInviteText(text);
      const separator = Platform.OS === 'ios' ? '&' : '?';
      await Linking.openURL(`sms:${separator}body=${encodeURIComponent(text)}`);
    } catch {
      await shareInviteText(text);
    }
  });
  const inviteContact = async (contact: Contacts.ExistingContact) => {
    const number = contact.phoneNumbers?.[0]?.number;
    await runInvite(async (text) => {
      if (!number) return shareInviteText(text);
      const separator = Platform.OS === 'ios' ? '&' : '?';
      const recipient = number.replace(/[^+\d]/g, '');
      try {
        await Linking.openURL(`sms:${recipient}${separator}body=${encodeURIComponent(text)}`);
      } catch {
        await shareInviteText(text);
      }
    });
  };

  const confirmRemove = (person: Friend) => {
    const perform = async () => {
      try {
        await removeFriend(person.id);
        await refresh();
      } catch (error) {
        Alert.alert('Friend not removed', error instanceof Error ? error.message : 'Try again.');
      }
    };
    const block = async () => {
      try {
        await blockUser(person.id);
        await refresh();
      } catch (error) {
        Alert.alert('Could not block', error instanceof Error ? error.message : 'Try again.');
      }
    };
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: person.display_name,
          options: ['Cancel', 'Remove friend', 'Block'],
          cancelButtonIndex: 0,
          destructiveButtonIndex: 2,
        },
        (index) => {
          if (index === 1) void perform();
          if (index === 2)
            Alert.alert(
              `Block ${person.display_name}?`,
              'They will not be able to find, invite, or send moments to you.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Block', style: 'destructive', onPress: () => void block() },
              ],
            );
        },
      );
    else
      Alert.alert(`Remove ${person.display_name}?`, undefined, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void perform() },
      ]);
  };

  const filteredContacts = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    const list = normalized
      ? contacts.filter((contact) => contact.name.toLocaleLowerCase().includes(normalized))
      : contacts;
    return list;
  }, [contacts, query]);

  const avatar = (name: string, index = 0) => (
    <View
      style={[
        styles.avatar,
        {
          backgroundColor: [colors.lavender, colors.peach, colors.apricot, colors.success][
            index % 4
          ],
        },
      ]}
    >
      <Text style={styles.initial}>{name[0]?.toUpperCase()}</Text>
    </View>
  );
  const personRow = (
    person: Friend,
    action?: ReactNode,
    onLongPress?: () => void,
    onPress?: () => void,
  ) => (
    <Pressable
      key={person.id}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `Chat with ${person.display_name}` : undefined}
      style={({ pressed }) => [styles.person, discovery && styles.sheetPerson, pressed && styles.pressed]}
    >
      <FriendAvatar person={person} large={discovery} />
      <View style={styles.personCopy}>
        <Text style={styles.name}>{person.display_name}</Text>
        <Text style={styles.username}>@{person.username}</Text>
      </View>
      {action ??
        (onPress ? (
          <SymbolView name="chevron.right" tintColor={colors.secondary} size={15} />
        ) : null)}
    </Pressable>
  );

  const showEmptyChat = !discovery && !params.username && loadedPeople
    && friends.length === 0 && requests.length === 0;
  const showFindFriends = !discovery && !params.username;
  const findFriendsButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="Find friends" onPress={() => router.push('/friend-discovery')}
      style={({ pressed }) => [styles.findButton, pressed && styles.findPressed]}>
      <GlassCapsule interactive />
      <SymbolView name="person.badge.plus" tintColor="#FFFFFF" size={18} weight="semibold" />
      <Text style={styles.findText}>Find friends</Text>
    </Pressable>
  );

  return (
    <Screen style={discovery ? styles.sheetScreen : undefined}>
      {!discovery && <FloatingProfileCircle />}
      {/* Back sits opposite the profile circle: same size, same line. */}
      {!discovery && (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={6}
          onPress={() => (router.canGoBack() ? router.back() : router.navigate('/(tabs)/moments'))} style={styles.backButton}>
          <GlassCapsule interactive />
          <SymbolView name="chevron.left" tintColor="#FFFFFF" size={18} weight="semibold" />
        </Pressable>
      )}
      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.apricot}
            onRefresh={() => {
              setRefreshing(true);
              void refresh();
            }}
          />
        }
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, discovery && styles.sheetContent, showEmptyChat && styles.emptyChatContent]}
      >
        {discovery ? <View style={styles.discoveryHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close friends" onPress={() => router.back()} style={styles.sheetClose}>
            <SymbolView name="xmark" tintColor="#171717" size={15} fallback={<Text style={styles.discoveryCopy}>×</Text>} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.discoveryTitle}>{friends.length} of 20 friends</Text>
          <Text style={styles.discoveryCopy}>Invite your <Text style={styles.sheetAccentText}>closest friends</Text></Text>
        </View> : <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={styles.pageTitle}>Friends</Text>
        </View>}
        {showFindFriends && findFriendsButton}
        {showEmptyChat && <View style={styles.emptyChat}>
          <SymbolView accessible={false} name="bubble.left.and.bubble.right" tintColor={colors.secondary} size={54} />
          <Text accessibilityRole="header" style={styles.emptyChatTitle}>Start with a friend</Text>
          <Text style={styles.emptyChatCopy}>Add someone to chat and share photos on Jello.</Text>
        </View>}

        {(discovery || params.username) && <>
        <TranslucentCard style={[styles.searchBar, discovery && styles.sheetSearch]}>
          <Image source={require('../../../assets/images/doodles/magnifying-glass.png')}
            tintColor={colors.secondary} style={{ width: 21, height: 21 }} contentFit="contain" />
          <TextInput
            value={query}
            onChangeText={(value) => {
              setQuery(value.replace(/^@/, ''));
              setResult(null);
            }}
            onSubmitEditing={() => void search()}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            textContentType="username"
            placeholder={discovery ? 'Add a new friend' : 'Search by Jello username'}
            placeholderTextColor={colors.secondary}
            style={styles.searchInput}
          />
        </TranslucentCard>
        {result ? (
          personRow(
            result,
            <Pressable disabled={busy || sentIds.includes(result.id) || friends.some((friend) => friend.id === result.id)} onPress={() => void add(result)} style={styles.addButton}>
              <Text style={styles.addButtonText}>{friends.some((friend) => friend.id === result.id) ? 'Added' : sentIds.includes(result.id) ? 'Requested' : busy ? 'Sending…' : '+ Add'}</Text>
            </Pressable>,
          )
        ) : query.trim().length >= 3 && !busy ? (
          <Pressable onPress={() => void search()} style={styles.usernameSearch}>
            <SymbolView name="at" tintColor={colors.apricot} size={20} />
            <Text style={styles.usernameSearchText}>Search Jello for @{query.trim()}</Text>
          </Pressable>
        ) : null}

        <View style={[styles.inviteNote, discovery && styles.sheetInvite]}>
          <Text accessibilityRole="header" style={[styles.inviteNoteTitle, discovery && styles.sheetSectionTitle]}>{discovery ? 'Find friends from other apps' : 'Share your Jello link'}</Text>
          <View style={[styles.shareOptions, discovery && styles.sheetShareOptions]}>
            {([
              { label: 'Insta', brand: instagramIcon, action: () => openSocial('instagram') },
              { label: 'Snap', brand: snapchatIcon, action: () => openSocial('snapchat') },
              { label: 'Messages', brand: messagesIcon, action: message },
              { label: 'Others', icon: 'link', action: share },
            ] as const).map((option) => (
              <Pressable key={option.label} accessibilityRole="button" accessibilityLabel={`Invite via ${option.label}`}
                accessibilityHint={option.label === 'Insta' || option.label === 'Snap' ? 'Copies the invite so you can paste it in a chat' : undefined}
                disabled={inviteBusy} onPress={() => void option.action()} style={styles.shareOption}>
                {'brand' in option
                  ? <View style={[styles.brandCircle, styles.sheetBrandCircle]}>
                      <GlassCapsule clear />
                      <View style={[styles.brandMask, option.label === 'Snap' && styles.snapBackground, option.label === 'Messages' && styles.messagesBackground]}>
                        <Image source={option.brand} style={[styles.brandIcon, option.label === 'Snap' && styles.snapIcon, option.label === 'Messages' && styles.messagesIcon]} contentFit="cover" />
                      </View>
                    </View>
                  : <View style={[styles.brandCircle, styles.sheetBrandCircle]}><GlassCapsule clear /><SymbolView name={option.icon} tintColor="#171717" size={24} fallback={<Text style={[styles.shareLabel, styles.onWhite]}>↗</Text>} /></View>}
                <Text style={styles.shareLabel}>{option.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        </>}
        {requests.length ? (
          <View style={styles.block}>
            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>Requests</Text>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{requests.length}</Text>
              </View>
            </View>
            {requests.map((request) =>
              personRow(
                request,
                <View style={styles.requestActions}>
                  <Pressable disabled={busy} onPress={() => void respond(request, false)}>
                    <Text style={styles.notNow}>Not now</Text>
                  </Pressable>
                  <Pressable
                    disabled={busy}
                    onPress={() => void respond(request, true)}
                    style={styles.addButton}
                  >
                    <Text style={styles.addButtonText}>Accept</Text>
                  </Pressable>
                </View>,
              ),
            )}
          </View>
        ) : null}

        {discovery && <View style={styles.block}>
          <Text accessibilityRole="header" style={styles.sheetSectionTitle}>Your Friends</Text>
          {friends.length ? friends.map((person) => personRow(
            person,
            nudgeAction(person),
            () => confirmRemove(person),
            () => router.push({
              pathname: '/chat/[id]',
              params: { id: person.id, name: person.display_name, username: person.username, avatarPath: person.avatar_path ?? '' },
            }),
          )) : loadedPeople && <Text style={styles.discoveryCopy}>Add a friend to start a chat.</Text>}
        </View>}

        {discovery && Platform.OS !== 'web' && <View style={styles.block}>
          <View style={styles.sectionHeading}>
            <Text accessibilityRole="header" style={styles.sheetSectionTitle}>Suggestions</Text>
            {contacts.length ? <Text style={styles.sectionMeta}>{contacts.length}</Text> : null}
          </View>
          {contactsGranted && !contacts.length ? (
            <Text style={styles.discoveryCopy}>No contacts available. You can still share an invite link.</Text>
          ) : !contacts.length ? (
            <Pressable accessibilityRole="button" onPress={() => setPermissionSheet(true)}
              style={({ pressed }) => [styles.contactsPrompt, pressed && styles.pressed]}>
                <Text style={styles.promptTitle}>Find people you know</Text>
                <Text style={styles.promptText}>
                  Contacts stay on this iPhone. Jello only uses them to help you invite friends.
                </Text>
              <Text style={styles.allowText}>Allow</Text>
            </Pressable>
          ) : (
            filteredContacts.slice(0, contactLimit).map((contact, index) => (
              <View key={contact.id} style={styles.person}>
                {avatar(contact.name, index)}
                <View style={styles.personCopy}>
                  <Text style={styles.name}>{contact.name}</Text>
                  <Text style={styles.username}>
                    {contact.phoneNumbers?.[0]?.label ?? 'Contact'}
                  </Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={`Invite ${contact.name}`}
                  disabled={inviteBusy} onPress={() => void inviteContact(contact)}
                  style={({ pressed }) => [styles.inviteButton, pressed && styles.pressed]}>
                  <Text style={styles.inviteButtonText}>Invite</Text>
                </Pressable>
              </View>
            ))
          )}
          {filteredContacts.length > contactLimit && <Pressable accessibilityRole="button" style={styles.showMore}
            onPress={() => setContactLimit((limit) => limit + 12)}>
            <Text style={styles.sectionMeta}>Show more</Text>
          </Pressable>}
        </View>}

        {!discovery && friends.length ? (
          <View style={styles.block}>
            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>Friends</Text>
              <Text style={styles.sectionMeta}>{friends.length}/20</Text>
            </View>
            {friends.map((person) =>
              personRow(
                person,
                nudgeAction(person),
                () => confirmRemove(person),
                () =>
                  router.push({
                    pathname: '/chat/[id]',
                    params: {
                      id: person.id,
                      name: person.display_name,
                      username: person.username,
                      avatarPath: person.avatar_path ?? '',
                    },
                  }),
              ),
            )}
          </View>
        ) : null}
      </ScrollView>

      <Modal
        visible={permissionSheet}
        transparent
        animationType={reduceMotion ? 'none' : 'fade'}
        onRequestClose={() => setPermissionSheet(false)}
      >
        <View style={styles.modalScrim}>
          <View style={styles.permissionCard}>
            <View style={styles.permissionArt}>
              <Image source={require('../../../assets/images/find-friends-people.png')}
                style={styles.permissionIcon} contentFit="contain" accessible={false} />
            </View>
            <Image source={require('../../../assets/images/find-friends-wordmark.png')}
              style={styles.permissionTitle} tintColor={SHEET_INK} contentFit="contain" accessible accessibilityLabel="Find your friends" />
            <Text style={styles.permissionCopy}>
              Allow contact access to quickly invite people already on your phone.
            </Text>
            <View style={styles.privacyRow}>
              <SymbolView name="lock.fill" tintColor={SHEET_MUTED} size={14} />
              <Text style={styles.privacyText}>Your contacts are never posted publicly</Text>
            </View>
            <Pressable onPress={() => setPermissionSheet(false)} style={styles.laterButton}>
              <Text style={styles.laterText}>Not now</Text>
            </Pressable>
            <Pressable onPress={() => void requestContacts()} style={styles.allowButton}>
              <Text style={styles.allowButtonText}>Allow contacts</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function FriendAvatar({ person, large = false }: { person: Friend; large?: boolean }) {
  const path = person.avatar_path;
  const { data: uri } = useQuery({
    queryKey: ['friend-avatar', person.id, path],
    queryFn: () => path ? getAvatarUrl(path) : null,
    enabled: Boolean(path),
  });
  return <View style={[styles.avatar, large && styles.sheetAvatar]}>
    {uri ? <Image source={uri} style={StyleSheet.absoluteFill} contentFit="cover" />
      : <Text style={[styles.friendInitial, large && styles.sheetFriendInitial]}>{person.display_name.trim()[0]?.toUpperCase() || '?'}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  emptyChatContent: { flexGrow: 1, paddingBottom: 74 },
  emptyChat: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.md, gap: 12 },
  emptyChatTitle: { ...AppTheme.typography.pageTitle, color: colors.text, textAlign: 'center', marginTop: 6 },
  emptyChatCopy: { ...AppTheme.typography.body, color: colors.text, textAlign: 'center', maxWidth: 260 },
  showMore: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  friendInitial: { fontFamily: avatarFont, fontSize: 20, fontWeight: '800', color: colors.text },
  sheetFriendInitial: { fontSize: 27 },
  sheetScreen: { backgroundColor: 'transparent' },
  sheetContent: { paddingHorizontal: 18, paddingTop: 17, paddingBottom: 44, gap: 25 },
  discoveryHeader: { alignItems: 'center', paddingTop: 34, paddingBottom: 4, gap: 8 },
  sheetClose: { position: 'absolute', top: 0, right: 0, width: 36, height: 36, borderRadius: 18, backgroundColor: '#EEECE7', alignItems: 'center', justifyContent: 'center' },
  discoveryTitle: { color: colors.text, fontFamily: avatarFont, fontSize: 25, fontWeight: '800' },
  discoveryCopy: { color: colors.text, fontFamily: avatarFont, fontSize: 15 },
  sheetSearch: { backgroundColor: '#17171970', borderRadius: 19 },
  sheetAccentText: { color: sheetAccent, fontWeight: '800' },
  sheetInvite: { maxWidth: 680, paddingHorizontal: 0, paddingVertical: 0, gap: 10 },
  sheetSectionTitle: { color: '#FFFFFF', fontFamily: avatarFont, fontSize: 18, fontWeight: '700', textAlign: 'left' },
  sheetShareOptions: { backgroundColor: 'transparent', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF2E', borderRadius: 21, padding: 13 },
  // Clear glass around each app icon, so it reads as one family with the other glass controls.
  sheetBrandCircle: { backgroundColor: 'transparent', width: 62, height: 62, borderRadius: 31, overflow: 'hidden' },
  backButton: { position: 'absolute', left: space.md, top: 12, zIndex: 10, width: tabActionSize, height: tabActionSize, borderRadius: tabActionSize / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  titleRow: { height: tabActionSize, marginTop: 12, alignItems: 'center', justifyContent: 'center' },
  pageTitle: { color: '#FFFFFF', fontSize: 30, lineHeight: 36, fontWeight: '900', letterSpacing: -1.2 },
  findButton: { alignSelf: 'center', height: 52, paddingHorizontal: 26, borderRadius: 26, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  findPressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
  findText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  sheetPerson: { minHeight: 76, borderBottomWidth: 0 },
  sheetAvatar: { width: 52, height: 52, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth, borderColor: '#DDD9D2' },
  inviteNote: { alignSelf: 'center', width: '100%', maxWidth: 408, paddingHorizontal: 22, paddingTop: 25, paddingBottom: 22 },
  inviteNoteTitle: { color: '#FFFFFF', fontWeight: '700', fontFamily: avatarFont, fontSize: 22, textAlign: 'center' },
  shareOptions: { flexDirection: 'row', gap: 2, marginTop: 3 },
  shareOption: { flex: 1, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 7 },
  shareLabel: { color: '#171717', fontFamily: avatarFont, fontSize: 11, fontWeight: '700', textAlign: 'center' },
  brandCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffffa0' },
  brandMask: { width: 54, height: 54, borderRadius: 27, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  brandIcon: { width: '100%', height: '100%' },
  snapBackground: { backgroundColor: '#FFFC00' },
  snapIcon: { width: '128%', height: '128%' },
  messagesBackground: { backgroundColor: '#24D438' },
  messagesIcon: { width: '110%', height: '110%' },
  content: { paddingHorizontal: space.lg, paddingBottom: 140, gap: 24 },
  inboxButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    right: 9,
    top: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.apricot,
    borderWidth: 2,
    borderColor: colors.raised,
  },
  searchBar: {
    height: 58,
    borderRadius: 19,
    backgroundColor: colors.raised,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  searchInput: { flex: 1, height: '100%', color: colors.text, fontFamily: avatarFont, fontSize: 17, fontWeight: '600' },
  usernameSearch: {
    minHeight: 52,
    borderRadius: 16,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  usernameSearchText: { color: colors.text, fontFamily: avatarFont, fontSize: 15, fontWeight: '600' },
  block: { gap: 0 },
  sectionHeading: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { color: colors.text, fontFamily: avatarFont, fontSize: 17, fontWeight: '700' },
  sectionMeta: { color: colors.text, fontFamily: avatarFont, fontSize: 13, fontWeight: '600' },
  person: {
    minHeight: 70,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  personCopy: { flex: 1 },
  avatar: {
    width: AppTheme.avatarSize.compact,
    height: AppTheme.avatarSize.compact,
    borderRadius: AppTheme.avatarSize.compact / 2,
    overflow: 'hidden',
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { color: '#FFFFFF', fontFamily: avatarFont, fontSize: 22, fontWeight: '800' },
  name: { color: colors.text, fontFamily: avatarFont, fontSize: 17, fontWeight: '600' },
  username: { color: colors.text, fontFamily: avatarFont, fontSize: 13, marginTop: 2 },
  pressed: { opacity: 0.58 },
  onWhite: { color: '#171717' },
  addButton: {
    ...paperActionSurface,
    backgroundColor: sheetAccent,
    borderColor: '#171717',
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  addButtonText: { ...paperActionText, fontFamily: avatarFont, color: '#171717' },
  inviteButton: {
    minHeight: 44,
    minWidth: 82,
    paddingHorizontal: 13,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: sheetAccent,
    borderRadius: radius.pill,
  },
  inviteButtonText: { color: '#171717', fontFamily: avatarFont, fontSize: 15, fontWeight: '700' },
  requestActions: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  notNow: { color: colors.text, fontFamily: avatarFont, fontWeight: '600' },
  badge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.apricot,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#FFFFFF', fontFamily: avatarFont, fontSize: 12, fontWeight: '800' },
  contactsPrompt: {
    marginTop: 8,
    width: '100%',
    maxWidth: 310,
    alignSelf: 'center',
    minHeight: 152,
    paddingVertical: 20,
    paddingHorizontal: 22,
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
  },
  promptTitle: { color: colors.text, fontFamily: avatarFont, fontSize: 23, lineHeight: 28, fontWeight: '700' },
  promptText: { color: colors.secondary, fontFamily: avatarFont, fontSize: 12, lineHeight: 17, marginTop: 4 },
  allowText: { color: colors.text, fontFamily: avatarFont, fontSize: 14, fontWeight: '700', marginTop: 10, textDecorationLine: 'underline' },
  modalScrim: { flex: 1, backgroundColor: '#000000B8', justifyContent: 'flex-end', padding: 14 },
  permissionCard: {
    borderRadius: 30,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 22,
    paddingTop: 28,
    paddingBottom: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  permissionArt: {
    width: 86,
    height: 86,
    borderRadius: 30,
    backgroundColor: `${colors.apricot}16`,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  permissionIcon: { width: 76, height: 52 },
  permissionTitle: { width: '100%', maxWidth: 300, aspectRatio: 3 },
  permissionCopy: {
    color: SHEET_INK,
    fontFamily: avatarFont, fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 330,
    marginTop: 9,
  },
  privacyRow: {
    marginTop: 22,
    marginBottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  privacyText: { color: SHEET_MUTED, fontFamily: avatarFont, fontSize: 13, fontWeight: '600' },
  laterButton: {
    width: '100%',
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: '#EEECE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  laterText: { color: SHEET_INK, fontFamily: avatarFont, fontSize: 16, fontWeight: '700' },
  allowButton: {
    width: '100%',
    height: 56,
    borderRadius: radius.pill,
    ...paperActionSurface,
    backgroundColor: SHEET_INK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allowButtonText: { ...paperActionText, color: '#FFFFFF', fontFamily: avatarFont, fontSize: 17 },
});
