import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ActionSheetIOS,
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AmbientBackground } from '@/components/AmbientBackground';
import { MaterialBackdrop } from '@/components/MaterialBackdrop';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBlockUserAndRefreshMoments } from '@/features/jello/momentsQuery';
import {
  deleteDirectMessageForMe,
  getAvatarUrl,
  listDirectMessages,
  reportDirectMessage,
  sendDirectMedia,
  sendDirectMessage,
  unsendDirectMessage,
  type DirectMessage,
} from '@/features/jello/api';
import { colors, space } from '@/theme/tokens';

export default function FriendChatScreen() {
  const blockUser = useBlockUserAndRefreshMoments();
  const { id, name, username, avatarPath } = useLocalSearchParams<{
    id: string;
    name?: string;
    username?: string;
    avatarPath?: string;
  }>();
  const { session } = useAuth();
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const mounted = useRef(true);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 150);
  const player = useAudioPlayer();
  const playerStatus = useAudioPlayerStatus(player);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const refresh = useCallback(
    async (quiet = false) => {
      if (!id) return;
      try {
        const items = await listDirectMessages(id);
        if (mounted.current) setMessages(items);
      } catch (error) {
        if (!quiet)
          Alert.alert(
            'Messages unavailable',
            error instanceof Error ? error.message : 'Try again.',
          );
      } finally {
        if (mounted.current) setLoading(false);
      }
    },
    [id],
  );
  useEffect(() => {
    mounted.current = true;
    const initial = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => void refresh(true), 3000);
    return () => {
      mounted.current = false;
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    if (!avatarPath) return;
    void getAvatarUrl(avatarPath)
      .then(setAvatarUrl)
      .catch(() => undefined);
  }, [avatarPath]);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setKeyboardVisible(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const send = async () => {
    const body = draft.trim();
    if (!id || !body || sending) return;
    setDraft('');
    setSending(true);
    const optimistic: DirectMessage = {
      id: `local-${Date.now()}`,
      sender_id: session?.user.id ?? '',
      recipient_id: id,
      body,
      created_at: new Date().toISOString(),
      kind: 'text',
      media_path: null,
      duration_ms: null,
    };
    setMessages((current) => [optimistic, ...current]);
    try {
      await sendDirectMessage(id, body);
      await refresh(true);
    } catch (error) {
      setMessages((current) => current.filter((item) => item.id !== optimistic.id));
      setDraft(body);
      Alert.alert('Message not sent', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setSending(false);
    }
  };
  const sendPhoto = async () => {
    if (!id || sending) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.78,
    });
    const asset = result.assets?.[0];
    if (result.canceled || !asset) return;
    setSending(true);
    try {
      await sendDirectMedia(id, 'image', asset.uri);
      await refresh(true);
    } catch (error) {
      Alert.alert('Photo not sent', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setSending(false);
    }
  };
  const toggleRecording = async () => {
    if (!id || sending) return;
    if (recorderState.isRecording) {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) return;
      setSending(true);
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        await sendDirectMedia(id, 'audio', uri, recorderState.durationMillis);
        await refresh(true);
      } catch (error) {
        Alert.alert(
          'Voice message not sent',
          error instanceof Error ? error.message : 'Try again.',
        );
      } finally {
        setSending(false);
      }
      return;
    }
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Microphone is off',
        'Allow microphone access in iPhone Settings to send voice messages.',
      );
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
  };
  const playVoice = (item: DirectMessage) => {
    if (!item.media_url) return;
    if (playingId === item.id && playerStatus.playing) {
      player.pause();
      setPlayingId(null);
      return;
    }
    player.replace(item.media_url);
    player.play();
    setPlayingId(item.id);
  };
  const removeMessage = async (item: DirectMessage, everywhere: boolean) => {
    setMessages((current) => current.filter((message) => message.id !== item.id));
    try {
      if (everywhere) await unsendDirectMessage(item.id);
      else await deleteDirectMessageForMe(item.id);
      await refresh(true);
    } catch (error) {
      await refresh(true);
      Alert.alert(
        everywhere ? 'Message not unsent' : 'Message not deleted',
        error instanceof Error ? error.message : 'Try again.',
      );
    }
  };
  const confirmMessageAction = (item: DirectMessage, everywhere: boolean) => {
    Alert.alert(
      everywhere ? 'Unsend message?' : 'Delete for you?',
      everywhere
        ? 'This message will disappear for both people.'
        : 'This message will only disappear from your chat.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: everywhere ? 'Unsend' : 'Delete',
          style: 'destructive',
          onPress: () => void removeMessage(item, everywhere),
        },
      ],
    );
  };
  const showReportReasons = (item: DirectMessage) => {
    const report = async (reason: 'harassment' | 'spam' | 'other') => {
      try {
        await reportDirectMessage(item.id, reason);
        Alert.alert('Report received', 'Jello can review the reported message. You can block this person from the chat menu.');
      } catch (error) {
        Alert.alert('Report not sent', error instanceof Error ? error.message : 'Try again or contact support.');
      }
    };
    if (Platform.OS === 'ios') {
      const reasons = ['harassment', 'spam', 'other'] as const;
      ActionSheetIOS.showActionSheetWithOptions({
        title: 'Report this message',
        message: 'Reporting gives Jello access to review this message.',
        options: ['Cancel', 'Harassment', 'Spam', 'Other'],
        cancelButtonIndex: 0,
      }, (index) => {
        const reason = reasons[index - 1];
        if (reason) void report(reason);
      });
      return;
    }
    Alert.alert('Report this message?', 'Jello can review the reported message.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Report', onPress: () => void report('other') },
    ]);
  };

  const confirmBlock = () => {
    if (!id) return;
    Alert.alert('Block this person?', 'You will no longer be able to send each other messages or moments.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: async () => {
        try {
          await blockUser(id);
          router.replace('/friends');
        } catch (error) {
          Alert.alert('Could not block', error instanceof Error ? error.message : 'Try again.');
        }
      } },
    ]);
  };

  const showMessageActions = (item: DirectMessage, currentTime: number) => {
    if (item.id.startsWith('local-')) return;
    const mine = item.sender_id === session?.user.id;
    const canUnsend =
      mine && currentTime - new Date(item.created_at).getTime() <= 15 * 60 * 1000;
    const options = ['Cancel', 'Delete for me'];
    if (canUnsend) options.push('Unsend');
    if (!mine) options.push('Report message');
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: 'Message',
          options,
          cancelButtonIndex: 0,
          destructiveButtonIndex: canUnsend ? 2 : 1,
        },
        (index) => {
          if (index === 1) confirmMessageAction(item, false);
          if (index === 2 && canUnsend) confirmMessageAction(item, true);
          if (index === 2 && !mine) showReportReasons(item);
        },
      );
      return;
    }
    Alert.alert('Message', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete for me', onPress: () => confirmMessageAction(item, false) },
      ...(!mine ? [{ text: 'Report message', onPress: () => showReportReasons(item) }] : []),
      ...(canUnsend
        ? [
            {
              text: 'Unsend',
              style: 'destructive' as const,
              onPress: () => confirmMessageAction(item, true),
            },
          ]
        : []),
    ]);
  };
  const displayName = name || 'Friend';
  const handle = username ? `@${username.replace(/^@/, '')}` : displayName;
  const recordingSeconds = Math.floor(recorderState.durationMillis / 1000);
  const recordingTime = `${Math.floor(recordingSeconds / 60)}:${String(recordingSeconds % 60).padStart(2, '0')}`;
  const canSendText = Boolean(draft.trim()) && !recorderState.isRecording && !sending;
  const avatar = (
    <View style={styles.avatar}>
      {avatarUrl ? (
        <Image source={{ uri: avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <Text style={styles.initial}>{displayName[0]?.toUpperCase()}</Text>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
      <AmbientBackground />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.page}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={12} style={styles.headerButton}>
            <SymbolView name="chevron.left" tintColor={colors.text} size={20} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Open shared memories" style={styles.identity}
            onPress={() => router.push({ pathname: '/shared-memories', params: { friendId: id, name: displayName } })}>
            {avatar}
            <Text numberOfLines={1} style={styles.username}>
              {handle}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Block this person" onPress={confirmBlock} hitSlop={12} style={styles.headerButton}>
            <SymbolView name="ellipsis" tintColor={colors.text} size={20} />
          </Pressable>
        </View>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.apricot} />
          </View>
        ) : (
          <FlatList
            style={styles.messageList}
            inverted
            data={messages}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => {
              const mine = item.sender_id === session?.user.id;
              return (
                <Pressable
                  onLongPress={() => showMessageActions(item, Date.now())}
                  delayLongPress={350}
                  accessibilityRole="button"
                  accessibilityLabel={`${mine ? 'Your' : `${displayName}'s`} ${item.kind} message`}
                  accessibilityHint="Long press for message actions"
                  style={({ pressed }) => [
                    styles.messageLine,
                    mine ? styles.mineLine : styles.theirLine,
                    pressed && styles.messagePressed,
                  ]}
                >
                  {item.kind === 'image' && item.media_url ? (
                    <Image
                      source={{ uri: item.media_url }}
                      style={styles.photo}
                      contentFit="cover"
                      transition={180}
                    />
                  ) : item.kind === 'audio' ? (
                    <Pressable
                      onPress={() => playVoice(item)}
                      style={[styles.voice, mine && styles.mineVoice]}
                    >
                      <SymbolView
                        name={
                          playingId === item.id && playerStatus.playing ? 'pause.fill' : 'play.fill'
                        }
                        tintColor={mine ? '#19171D' : colors.text}
                        size={16}
                      />
                      <View style={styles.wave}>
                        {[8, 16, 11, 22, 14, 19, 9, 17].map((height, index) => (
                          <View
                            key={index}
                            style={[styles.bar, { height }, mine && styles.mineBar]}
                          />
                        ))}
                      </View>
                      <Text style={[styles.duration, mine && styles.mineBody]}>
                        {Math.max(1, Math.round((item.duration_ms ?? 0) / 1000))}s
                      </Text>
                    </Pressable>
                  ) : (
                    <View style={[styles.bubble, mine ? styles.mineBubble : styles.theirBubble]}>
                      <Text style={[styles.body, mine && styles.mineBody]}>{item.body}</Text>
                    </View>
                  )}
                  <Text style={styles.time}>
                    {new Date(item.created_at).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </Text>
                </Pressable>
              );
            }}
            contentContainerStyle={messages.length ? styles.messages : styles.emptyMessages}
            ListEmptyComponent={
              <View style={styles.empty}>
                {avatar}
                <Text style={styles.emptyTitle}>You and {displayName}</Text>
                <Text style={styles.emptyCopy}>Send a message, photo, or voice note.</Text>
              </View>
            }
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
          />
        )}
        <SafeAreaView edges={keyboardVisible ? [] : ['bottom']} style={styles.composerSafeArea}>
          <MaterialBackdrop />
          <View style={styles.composer}>
            <Pressable
              onPress={() => void sendPhoto()}
              disabled={sending || recorderState.isRecording}
              accessibilityRole="button"
              accessibilityLabel="Choose a photo"
              style={styles.mediaButton}
            >
              <SymbolView name="photo" tintColor={colors.text} size={21} />
            </Pressable>
            {recorderState.isRecording ? (
              <View style={styles.nativeRecording} accessibilityLiveRegion="polite">
                <View style={styles.recordDot} />
                <SymbolView name="waveform" tintColor={colors.text} size={19} />
                <Text style={styles.recordingTime}>{recordingTime}</Text>
              </View>
            ) : (
              <TextInput
                value={draft}
                onChangeText={setDraft}
                editable={!recorderState.isRecording}
                placeholder={recorderState.isRecording ? 'Recording…' : 'Message'}
                placeholderTextColor={colors.secondary}
                multiline
                maxLength={1000}
                style={styles.input}
              />
            )}
            <Pressable
              onPress={() => void toggleRecording()}
              disabled={sending}
              accessibilityRole="button"
              accessibilityLabel={
                recorderState.isRecording ? 'Stop and send voice message' : 'Record voice message'
              }
              style={[styles.mediaButton, recorderState.isRecording && styles.recordButtonActive]}
            >
              <SymbolView
                name={recorderState.isRecording ? 'stop.fill' : 'mic.fill'}
                tintColor={recorderState.isRecording ? '#FFFFFF' : colors.text}
                size={19}
              />
            </Pressable>
            <Pressable
              onPress={() => void send()}
              disabled={!canSendText}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              accessibilityState={{ disabled: !canSendText }}
              style={[styles.send, !canSendText && styles.sendDisabled]}
            >
              <SymbolView
                name="arrow.up"
                tintColor={canSendText ? '#19171D' : colors.secondary}
                size={18}
              />
            </Pressable>
          </View>
        </SafeAreaView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  header: {
    height: 96,
    paddingHorizontal: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  identity: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initial: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  username: { maxWidth: 190, color: colors.text, fontSize: 13, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  messageList: { flex: 1 },
  messages: { paddingHorizontal: space.lg, paddingVertical: 18, gap: 5 },
  emptyMessages: { flexGrow: 1, justifyContent: 'center', padding: space.xl },
  messageLine: { maxWidth: '82%', marginVertical: 3 },
  messagePressed: { opacity: 0.72 },
  mineLine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  theirLine: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  bubble: { paddingHorizontal: 15, paddingVertical: 10, borderRadius: 20 },
  mineBubble: { backgroundColor: colors.apricot, borderBottomRightRadius: 6 },
  theirBubble: { backgroundColor: colors.raised, borderBottomLeftRadius: 6 },
  body: { color: colors.text, fontSize: 16, lineHeight: 21 },
  mineBody: { color: '#FFFFFF' },
  time: { color: colors.text, fontSize: 10, marginTop: 4, marginHorizontal: 3 },
  photo: { width: 220, height: 275, borderRadius: 22, backgroundColor: colors.raised },
  voice: {
    height: 52,
    minWidth: 210,
    borderRadius: 26,
    backgroundColor: colors.raised,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 11,
  },
  mineVoice: { backgroundColor: colors.apricot },
  wave: { flex: 1, height: 24, flexDirection: 'row', alignItems: 'center', gap: 3 },
  bar: { width: 3, borderRadius: 2, backgroundColor: colors.text },
  mineBar: { backgroundColor: '#19171D' },
  duration: { color: colors.text, fontSize: 12, fontWeight: '700' },
  empty: { alignItems: 'center' },
  emptyTitle: { color: colors.text, fontSize: 21, fontWeight: '800', marginTop: 16 },
  emptyCopy: { color: colors.text, fontSize: 14, marginTop: 5, textAlign: 'center' },
  nativeRecording: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.raised,
  },
  recordDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  recordingTime: {
    color: colors.text,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  composer: {
    paddingHorizontal: 10,
    paddingTop: 9,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  composerSafeArea: { backgroundColor: 'transparent' },
  mediaButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordButtonActive: { backgroundColor: colors.danger },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    borderRadius: 22,
    backgroundColor: colors.raised,
    color: colors.text,
    fontSize: 16,
    lineHeight: 20,
    paddingHorizontal: 15,
    paddingTop: 11,
    paddingBottom: 10,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.apricot,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { backgroundColor: colors.raised },
});
