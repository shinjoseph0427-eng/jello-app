import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useMicrophonePermissions, type CameraType } from 'expo-camera';
import { File as FsFile } from 'expo-file-system';
import { GlassView, isGlassEffectAPIAvailable } from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen } from '@/components/Screen';
import { useCameraSession } from '@/features/jello/useCameraSession';
import { useCameraAccess } from '@/features/jello/useCameraAccess';
import { useCameraZoom } from '@/features/jello/useCameraZoom';
import { useAuth } from '@/features/auth/AuthProvider';
import { useFirstJelloGuide } from '@/features/onboarding/firstJelloGuide';
import { saveNotificationPrompt, shouldReaskNotifications } from '@/features/notifications/permissionPrompt';
import { shareInviteLink } from '@/features/invites/shareInvite';
import { CoachMark } from '@/components/CoachMark';
import { FirstJelloCelebration } from '@/components/FirstJelloCelebration';
import { FloatingProfileCircle } from '@/components/MainTabHeader';
import { listFriends, type Friend } from '@/features/jello/api';
import { groupsQuery } from '@/features/groups/queries';
import { videoSharingAvailable } from '@/features/clips/api';
import {
  CLIP_MAX_MS, clipMediaAvailable, clipPoster, ClipMediaUnavailableError, LOOP_SOURCE_MS, loopAvailable, makeLoop, prepareClip,
  type ClipPoster, type PreparedClip,
} from '@/features/clips/media';
import { clipQueueErrorMessage, enqueueClip, type ClipDestinations } from '@/features/clips/outbox';
import { markSharedToday } from '@/features/notifications/dailyReminder';
import { track } from '@/lib/analytics';
import { colors, roundedLabelFont, space, paperActionText, paperActionSurface } from '@/theme/tokens';

// expo-video players are native objects; setting a property is the documented way to control them.
const setPlayerMuted = (player: VideoPlayer, value: boolean) => { player.muted = value; };

const glassAvailable = isGlassEffectAPIAvailable();
function GlassControl({ children, tint = '#08080A88' }: PropsWithChildren<{ tint?: string }>) {
  if (glassAvailable)
    return (
      <GlassView isInteractive glassEffectStyle="regular" tintColor={tint} style={styles.glass}>
        {children}
      </GlassView>
    );
  return <View style={[styles.glass, styles.glassFallback, { backgroundColor: tint }]}>{children}</View>;
}

const flipIcon = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M5 12a11 11 0 0 1 20-3l2 4M22 12l5 2 2-5M27 20a11 11 0 0 1-20 3l-2-4m5 1-5-2-2 5" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
);

// The ring around the shutter: one continuous arc that fills over exactly CLIP_MAX_MS.
// Built from two clipped half-rings so it needs no SVG dependency.
const RING_SIZE = 96;
const RING_STROKE = 4;
const HALF = RING_SIZE / 2;
function ProgressRing({ progress }: { progress: SharedValue<number> }) {
  const rightStyle = useAnimatedStyle(() => {
    const value = progress.get();
    return { opacity: value > 0 ? 1 : 0, transform: [{ rotate: `${Math.min(value, 0.5) * 360}deg` }] };
  });
  const leftStyle = useAnimatedStyle(() => {
    const value = progress.get();
    return { opacity: value > 0.5 ? 1 : 0, transform: [{ rotate: `${Math.max(value - 0.5, 0) * 360}deg` }] };
  });
  return (
    <View pointerEvents="none" style={styles.ring}>
      <View style={[styles.ringCircle, styles.ringTrack]} />
      <View style={[styles.ringHalf, { left: HALF }]}>
        <Animated.View style={[styles.ringRotor, { left: -HALF }, rightStyle]}>
          <View style={[styles.ringHalf, { left: 0 }]}><View style={[styles.ringCircle, styles.ringFill]} /></View>
        </Animated.View>
      </View>
      <View style={[styles.ringHalf, { left: 0 }]}>
        <Animated.View style={[styles.ringRotor, { left: 0 }, leftStyle]}>
          <View style={[styles.ringHalf, { left: HALF }]}><View style={[styles.ringCircle, styles.ringFill, { left: -HALF }]} /></View>
        </Animated.View>
      </View>
    </View>
  );
}

function ClipPreview({ uri, muted }: { uri: string; muted: boolean }) {
  const player = useVideoPlayer({ uri }, (instance) => {
    instance.loop = true;
    instance.play();
  });
  useEffect(() => {
    setPlayerMuted(player, muted);
  }, [muted, player]);
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />;
}

type CaptureMode = 'video' | 'loop';
const MODE_KEY = 'jello.camera-mode.v1';
// previewUri: for Loops, the processed forward-and-reverse file once it's ready.
type Captured = { rawUri: string; source: 'camera' | 'library'; mode: CaptureMode; previewUri?: string };
type Preparation = { muted: boolean; promise: Promise<{ clip: PreparedClip; poster: ClipPoster }> };

function prepare(rawUri: string, muted: boolean, mode: CaptureMode): Preparation {
  const startedAt = Date.now();
  // A Loop is encoded on device with its real reversed frames and no sound.
  const promise = (mode === 'loop' ? makeLoop(rawUri) : prepareClip(rawUri, muted)).then(async (clip) => {
    if (mode === 'loop') track('loop_processing_duration', { ms: Date.now() - startedAt });
    return { clip, poster: await clipPoster(clip.uri) };
  });
  void promise.catch(() => undefined);
  return { muted: mode === 'loop' ? true : muted, promise };
}

const discard = (preparation: Preparation | null) => {
  void preparation?.promise.then(({ clip, poster }) => {
    for (const uri of [clip.uri, poster.uri]) try { new FsFile(uri).delete(); } catch {}
  }).catch(() => undefined);
};

export default function CameraScreen() {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const camera = useRef<CameraView>(null);
  const { permission, requestAccess, actionLabel } = useCameraAccess();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [mode, setMode] = useState<CaptureMode>('video');
  useEffect(() => {
    void AsyncStorage.getItem(MODE_KEY).then((value) => { if (value === 'loop' && loopAvailable()) setMode('loop'); }).catch(() => undefined);
  }, []);
  const chooseMode = (value: CaptureMode) => {
    if (recordingRef.current || value === mode) return;
    if (value === 'loop' && !loopAvailable()) {
      Alert.alert('Update needed', 'Update jello to record Loops.');
      return;
    }
    setMode(value);
    void AsyncStorage.setItem(MODE_KEY, value).catch(() => undefined);
    void Haptics.selectionAsync().catch(() => undefined);
    track('camera_mode_selected', { mode: value });
  };
  const [captured, setCaptured] = useState<Captured | null>(null);
  const [muted, setMuted] = useState(false);
  const preparation = useRef<Preparation | null>(null);
  const [recording, setRecording] = useState(false);
  const recordingRef = useRef(false);
  const recordStartedAt = useRef(0);
  const pendingStop = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const progress = useSharedValue(0);
  const [galleryPreview, setGalleryPreview] = useState<string>();
  const [tipDismissed, setTipDismissed] = useState(false);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [sameMoment, setSameMoment] = useState(false);
  const [chainExportAllowed, setChainExportAllowed] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const { previewActive, previewFailed, cameraReady, sessionKey, restartPreview, onCameraReady, onMountError } =
    useCameraSession(Boolean(permission?.granted && !captured));
  const { session } = useAuth();
  const userId = session?.user.id;
  const guide = useFirstJelloGuide(userId);
  const { data: groups = [] } = useQuery(groupsQuery(userId));
  const { data: sharingAvailable } = useQuery({
    queryKey: ['video-sharing', userId],
    queryFn: videoSharingAvailable,
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
  });
  // ?group=<id> preselects a group; ?together=<session> adds your clip to that Together moment;
  // ?reply=<post> replies to a group clip.
  const { group: groupParam, together: contributeTo, reply: replyTo, chain: chainId } =
    useLocalSearchParams<{ group?: string; together?: string; reply?: string; chain?: string }>();
  const [appliedGroupParam, setAppliedGroupParam] = useState<string>();
  if (groupParam && groupParam !== appliedGroupParam) {
    setAppliedGroupParam(groupParam);
    setSelectedGroupIds((current) => current.includes(groupParam) ? current : [...current, groupParam]);
  }
  const directTarget = Boolean(contributeTo || replyTo || chainId);
  const recipientCount = selectedIds.length + selectedGroupIds.length;
  const [celebrating, setCelebrating] = useState(false);
  const { zoom, label: zoomLabel, pinch, labelStyle: zoomLabelStyle, resetZoom } = useCameraZoom(previewActive && !captured);
  const recordMuted = !micPermission?.granted;

  useFocusEffect(
    useCallback(() => {
      listFriends().then(setFriends).catch(() => setFriends([]));
    }, []),
  );
  const selected = useMemo(() => friends.filter((friend) => selectedIds.includes(friend.id)), [friends, selectedIds]);
  const filtered = useMemo(() => {
    const value = query.trim().toLocaleLowerCase();
    return value
      ? friends.filter((friend) =>
          friend.display_name.toLocaleLowerCase().includes(value) || friend.username.toLocaleLowerCase().includes(value))
      : friends;
  }, [friends, query]);

  useEffect(() => () => { if (pendingStop.current) clearTimeout(pendingStop.current); }, []);

  const accept = (rawUri: string, source: Captured['source']) => {
    setCaptured({ rawUri, source, mode });
    setMuted(false);
    const current = prepare(rawUri, false, mode);
    preparation.current = current;
    if (mode === 'loop') {
      current.promise.then(({ clip }) => {
        track('loop_recording_completed');
        setCaptured((value) => value?.rawUri === rawUri ? { ...value, previewUri: clip.uri } : value);
      }).catch((error: unknown) => {
        track('loop_processing_failed');
        if (preparation.current !== current) return;
        Alert.alert('Loop didn’t work', error instanceof Error ? error.message : 'Try recording again.');
        restartPreview();
        setCaptured(null);
        preparation.current = null;
      });
    }
    track(source === 'camera' ? 'clip_recorded' : 'clip_imported', { mode });
    guide.goTo(3);
  };

  const stopAtRingEnd = () => {
    if (recordingRef.current) camera.current?.stopRecording();
  };

  const stopRecording = () => {
    if (!recordingRef.current) return;
    cancelAnimation(progress);
    // Very short taps still produce a usable clip: stop no earlier than 0.6 s in.
    const remaining = 600 - (Date.now() - recordStartedAt.current);
    if (remaining > 0) {
      if (!pendingStop.current) pendingStop.current = setTimeout(() => camera.current?.stopRecording(), remaining);
      return;
    }
    camera.current?.stopRecording();
  };

  const startRecording = async () => {
    const currentCamera = camera.current;
    if (busy || recordingRef.current || !currentCamera || !cameraReady) return;
    if (!clipMediaAvailable()) {
      Alert.alert('Update needed', new ClipMediaUnavailableError().message);
      return;
    }
    setTipDismissed(true);
    // Ask for the microphone the first time someone records. If they say no, clips are silent.
    if (micPermission && !micPermission.granted && micPermission.canAskAgain) {
      const answer = await requestMicPermission().catch(() => null);
      if (answer?.granted) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    recordingRef.current = true;
    recordStartedAt.current = Date.now();
    const ringMs = mode === 'loop' ? LOOP_SOURCE_MS : CLIP_MAX_MS;
    if (mode === 'loop') track('loop_recording_started');
    setRecording(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    try {
      // The ring is the clock: recording stops the moment it closes. maxDuration is only a backstop,
      // and prepareClip still trims anything past CLIP_MAX_MS.
      const pending = currentCamera.recordAsync({ maxDuration: ringMs / 1000 + 1 });
      progress.set(0);
      progress.set(withTiming(1, { duration: ringMs, easing: Easing.linear }, (finished) => {
        if (finished) scheduleOnRN(stopAtRingEnd);
      }));
      const result = await pending;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      if (!result?.uri) throw new Error('Recording produced no file');
      setGalleryPreview(undefined);
      accept(result.uri, 'camera');
    } catch (error) {
      if (__DEV__) console.warn('[JelloCamera] Recording failed:', error);
      restartPreview();
      Alert.alert('Couldn’t record', 'Wait for the camera preview, then try again.');
    } finally {
      if (pendingStop.current) clearTimeout(pendingStop.current);
      pendingStop.current = undefined;
      recordingRef.current = false;
      setRecording(false);
      cancelAnimation(progress);
      progress.set(0);
    }
  };

  const openGallery = async () => {
    if (busy || recordingRef.current) return;
    if (!clipMediaAvailable()) {
      Alert.alert('Update needed', new ClipMediaUnavailableError().message);
      return;
    }
    setBusy(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'],
        allowsEditing: true,
        videoMaxDuration: CLIP_MAX_MS / 1000,
        quality: 1,
      });
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      setGalleryPreview(asset.uri);
      accept(asset.uri, 'library');
    } catch {
      Alert.alert('Couldn’t open videos', 'Try opening your library again.');
    } finally {
      setBusy(false);
    }
  };

  const retake = () => {
    track('clip_retaken', { mode: captured?.mode ?? mode });
    discard(preparation.current);
    restartPreview();
    setCaptured(null);
    preparation.current = null;
  };

  const openPicker = () => {
    setPickerOpen(true);
    guide.goTo(4);
  };
  const inviteFromGuide = () => {
    void shareInviteLink('first_jello_guide').catch(() => Alert.alert('Invite unavailable', 'Try again in a moment.'));
  };
  // One follow-up pre-prompt for people who skipped notifications during onboarding.
  const maybeReaskNotifications = async () => {
    if (!userId || !await shouldReaskNotifications(userId)) return;
    await saveNotificationPrompt(userId, 'skipped', true);
    router.push({ pathname: '/onboarding/notifications', params: { reask: '1' } });
  };
  const finishCelebration = useCallback(() => {
    setCelebrating(false);
    void maybeReaskNotifications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  const openFriendDiscovery = () => {
    setPickerOpen(false);
    router.push('/friend-discovery');
  };
  const toggleGroup = (id: string) => {
    setSelectedGroupIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
    void Haptics.selectionAsync().catch(() => undefined);
  };
  const toggleRecipient = (id: string) => {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
    void Haptics.selectionAsync().catch(() => undefined);
  };
  const showTip = previewActive && cameraReady && !previewFailed && !captured && !tipDismissed;
  useEffect(() => {
    if (!showTip) return;
    const timer = setTimeout(() => setTipDismissed(true), 3200);
    return () => clearTimeout(timer);
  }, [showTip]);

  const send = async () => {
    if (!captured || busy) return;
    if (!directTarget && !recipientCount) {
      openPicker();
      return;
    }
    if (sharingAvailable === false) {
      Alert.alert('Video sharing is in testing', 'Clips can only be shared from test accounts right now. Your clip stays here.');
      return;
    }
    setBusy(true);
    try {
      let current = preparation.current;
      if (!current || (captured.mode === 'video' && current.muted !== muted)) {
        current = prepare(captured.rawUri, muted, captured.mode);
        preparation.current = current;
      }
      const { clip, poster } = await current.promise;
      const destinations: ClipDestinations = contributeTo
        ? { contributeTo }
        : replyTo
          ? { replyTo }
          : chainId
            ? { chainId, chainExportAllowed, chainCaptureMode: captured.mode }
          : {
              groupIds: selectedGroupIds,
              together: selectedIds.length ? { friendIds: selectedIds, kind: sameMoment ? 'same_moment' : 'together' } : undefined,
            };
      await enqueueClip(clip, poster, destinations);
      void markSharedToday();
      restartPreview();
      setCaptured(null);
      preparation.current = null;
      setSelectedIds([]);
      setSelectedGroupIds([]);
      setSameMoment(false);
      setChainExportAllowed(true);
      setPickerOpen(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if (contributeTo) {
        router.replace({ pathname: '/together/[id]', params: { id: contributeTo } });
        return;
      }
      if (replyTo) {
        router.back();
        return;
      }
      if (chainId) {
        router.replace({ pathname: '/chains/[id]', params: { id: chainId } });
        return;
      }
      if (guide.completeFirstSend()) setCelebrating(true);
      else void maybeReaskNotifications();
    } catch (error) {
      Alert.alert('Clip couldn’t be sent', clipQueueErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (!permission?.granted)
    return (
      <Screen ambient="mesh">
        <FloatingProfileCircle />
        <View style={styles.permission}>
          <Text style={styles.permissionTitle}>Allow camera access</Text>
          <Text style={styles.permissionCopy}>Record 3 seconds of your day and share it with your people.</Text>
          <Pressable accessibilityRole="button" disabled={!permission} onPress={() => void requestAccess()} style={styles.permissionButton}>
            <Text style={styles.permissionButtonText}>{actionLabel}</Text>
          </Pressable>
        </View>
      </Screen>
    );

  const targetLabel = contributeTo ? 'Adding to your Together moment' : replyTo ? 'Replying with a clip' : chainId ? 'Your turn in this Thread' : null;

  return (
    <View style={styles.cameraScreen}>
      <View style={styles.cameraArea}>
        <GestureDetector gesture={pinch}>
          <View style={styles.frame}>
            {captured ? (
              captured.mode === 'loop'
                ? captured.previewUri
                  ? <ClipPreview uri={captured.previewUri} muted />
                  : <View style={styles.loopProcessing}><Text style={styles.loopProcessingText}>Making your Loop…</Text></View>
                : <ClipPreview uri={captured.rawUri} muted={muted} />
            ) : (
              previewActive && <CameraView key={sessionKey} ref={camera}
                style={styles.cameraPreview}
                facing={facing} mirror={facing === 'front'} mode="video" zoom={zoom}
                videoQuality="1080p" mute={recordMuted}
                onCameraReady={onCameraReady} onMountError={onMountError} />
            )}
            {previewActive && previewFailed && !captured && <Pressable accessibilityRole="button"
              onPress={restartPreview} style={styles.previewRecovery}>
              <Text style={{ color: colors.text }}>Restart camera</Text>
            </Pressable>}
            <View style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
              {captured ? (
                <>
                  <Pressable accessibilityRole="button" accessibilityLabel="Retake clip" disabled={busy} onPress={retake} style={styles.control}>
                    <GlassControl><SymbolView name="chevron.left" tintColor="#FFFFFF" size={21} /></GlassControl>
                  </Pressable>
                  {captured.mode === 'loop' ? (
                    <View accessible accessibilityLabel="Loop, silent" style={styles.loopChip}>
                      <SymbolView name="infinity" tintColor="#FFFFFF" size={15} weight="semibold" />
                      <Text style={styles.loopChipText}>LOOP</Text>
                    </View>
                  ) : (
                    <Pressable accessibilityRole="switch" accessibilityState={{ checked: muted }}
                      accessibilityLabel={muted ? 'Sound off' : 'Sound on'} onPress={() => setMuted((value) => !value)} style={styles.control}>
                      <GlassControl>
                        <SymbolView name={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} tintColor="#FFFFFF" size={19} />
                      </GlassControl>
                    </Pressable>
                  )}
                </>
              ) : guide.showNudge ? (
                <View pointerEvents="none" style={styles.tip}><Text style={styles.tipText}>share your first 3 seconds ✨</Text></View>
              ) : showTip ? (
                <View pointerEvents="none" style={styles.tip}>
                  <Image source={require('../../../assets/images/doodles/light-bulb.png')} tintColor="#FFFFFF" style={styles.tipIcon} contentFit="contain" />
                  <Text style={styles.tipText}>Tap the button to record 3 seconds</Text>
                </View>
              ) : null}
            </View>
            {targetLabel && <View pointerEvents="none" style={styles.targetChip}><Text style={styles.targetChipText}>{targetLabel}</Text></View>}
            {chainId && captured && <View style={styles.chainConsent}>
              <View style={styles.chainConsentCopy}><Text style={styles.chainConsentTitle}>Include in saved Thread</Text><Text style={styles.chainConsentText}>Allow this clip in videos participants save or share outside jello.</Text></View>
              <Switch value={chainExportAllowed} onValueChange={setChainExportAllowed} accessibilityLabel="Allow this clip in saved or shared Thread videos" />
            </View>}
            {!captured && <Animated.View pointerEvents="none" style={[styles.zoomLabel, zoomLabelStyle]}>
              <Text accessibilityLiveRegion="polite" style={styles.zoomLabelText}>{zoomLabel}</Text>
            </Animated.View>}
            {recordMuted && !captured && micPermission && !micPermission.canAskAgain && (
              <View pointerEvents="none" style={styles.mutedNote}><Text style={styles.mutedNoteText}>Recording without sound</Text></View>
            )}
          </View>
        </GestureDetector>
        <View pointerEvents="box-none" style={[styles.cameraHeader, { height: insets.top + 58, paddingTop: insets.top + 12 }]}>
          <View style={styles.cameraHeaderRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Start a Jello Thread" onPress={() => router.push('/chains/new')} style={[styles.headerGlass, styles.chainPill]}>
              <GlassControl><View style={styles.friendsPillContent}><SymbolView name="link" size={18} tintColor="#FFFFFF" /><Text style={styles.headerLabel}>Thread</Text></View></GlassControl>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Open friends, ${friends.length} friends`}
              onPress={() => router.push('/friend-discovery')} style={[styles.headerGlass, styles.friendsPill]}>
              <GlassControl><View style={styles.friendsPillContent}><SymbolView name="person.2.fill" size={21} tintColor="#FFFFFF" fallback={<Text style={styles.headerLabel}>♟</Text>} /><Text style={styles.headerLabel}>{friends.length} {friends.length === 1 ? 'Friend' : 'Friends'}</Text></View></GlassControl>
            </Pressable>
          </View>
        </View>
        {!captured && (
          <View style={[styles.modeRow, { bottom: Math.max(insets.bottom, space.md) + 72 + RING_SIZE + 26 }]}
            accessibilityRole="tablist" pointerEvents={recording ? 'none' : 'auto'}>
            {(['video', 'loop'] as const).map((value) => (
              <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: mode === value, disabled: recording }}
                accessibilityLabel={value === 'video' ? 'Video, up to 3 seconds' : 'Loop, plays forward then back'}
                disabled={recording} hitSlop={10} onPress={() => chooseMode(value)} style={styles.modeItem}>
                <Text style={[styles.modeText, mode === value && styles.modeTextOn, recording && mode !== value && styles.modeHidden]}>
                  {value === 'video' ? 'VIDEO' : 'LOOP'}
                </Text>
                <View style={[styles.modeDot, mode === value && styles.modeDotOn]} />
              </Pressable>
            ))}
          </View>
        )}
        <View style={[styles.bottomBar, {
          minHeight: 212 + insets.bottom,
          paddingBottom: Math.max(insets.bottom, space.md) + 72,
        }]}>
          {captured ? (
            <>
              {directTarget ? <View style={styles.recipientPill} /> : (
                <Pressable accessibilityRole="button" accessibilityLabel="Choose recipients" onPress={openPicker} style={styles.recipientPill}>
                  <GlassControl>
                    <View style={styles.recipientContent}>
                      {selected.slice(0, 3).map((person, index) => (
                        <View key={person.id} style={[styles.miniAvatar, index > 0 && styles.avatarOverlap]}>
                          <Text style={styles.miniAvatarText}>{person.display_name[0]?.toUpperCase()}</Text>
                        </View>
                      ))}
                      <Text style={styles.recipientLabel}>{recipientCount ? `${recipientCount} selected` : 'Send to'}</Text>
                    </View>
                  </GlassControl>
                </Pressable>
              )}
              <Pressable accessibilityRole="button" disabled={busy}
                accessibilityLabel={directTarget ? 'Send clip' : recipientCount ? `Send to ${recipientCount} ${recipientCount === 1 ? 'recipient' : 'recipients'}` : 'Choose friends'}
                onPress={() => void send()} style={[styles.sendControl, busy && styles.disabled]}>
                <GlassControl tint={directTarget || recipientCount ? '#FFFFFFD9' : undefined}>
                  <SymbolView name={directTarget || recipientCount ? 'arrow.up' : 'person.badge.plus'}
                    tintColor={directTarget || recipientCount ? '#000000' : '#FFFFFF'} size={24} />
                </GlassControl>
              </Pressable>
            </>
          ) : (
            <>
              <Pressable accessibilityRole="button" accessibilityLabel="Choose a video from your library"
                disabled={busy || recording} onPress={() => void openGallery()} style={styles.shutterSide}>
                <View style={styles.photoStack}>
                  <View style={[styles.photoTile, styles.backTile]} />
                  <View style={[styles.photoTile, styles.frontTile]}>
                    {galleryPreview ? <Image source={galleryPreview} style={StyleSheet.absoluteFill} contentFit="cover" />
                      : <Text style={styles.galleryMark}>＋</Text>}
                  </View>
                </View>
              </Pressable>
              <View style={styles.shutterWrap}>
                <ProgressRing progress={progress} />
                <Pressable accessibilityRole="button"
                  accessibilityLabel={recording ? 'Stop recording' : mode === 'loop' ? 'Record a Loop' : 'Record a 3-second clip'}
                  accessibilityState={{ busy: recording }}
                  disabled={busy || !cameraReady}
                  onPress={() => (recording ? stopRecording() : void startRecording())}
                  style={[styles.shutter, (busy || !cameraReady) && styles.disabled]}>
                  <View style={[styles.shutterInner, recording && styles.shutterRecording]} />
                </Pressable>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Switch camera"
                disabled={busy || recording} onPress={() => {
                  restartPreview();
                  resetZoom();
                  setFacing((value) => value === 'back' ? 'front' : 'back');
                }}
                style={styles.shutterSide}>
                <Image source={flipIcon} style={styles.flipIcon} />
              </Pressable>
            </>
          )}
        </View>
      </View>
      {guide.step === 1 && !captured && !recording && <CoachMark style={styles.coachAboveShutter}
        text="this is your camera 🎥 record 3 seconds of your day, your people add theirs"
        actionLabel="next" onAction={() => guide.goTo(2)} onSkip={guide.skip} />}
      {guide.step === 2 && !captured && !recording && <CoachMark style={styles.coachAboveShutter}
        text="tap to record your first 3 seconds" onSkip={guide.skip} />}
      {guide.step === 3 && captured && !directTarget && (friends.length || groups.length
        ? <CoachMark style={styles.coachAboveSend} arrow="left" text="now pick who gets it" onSkip={guide.skip} />
        : <CoachMark style={styles.coachAboveSend} text="no friends here yet. invite one to send it to 💌"
          actionLabel="invite a friend" onAction={inviteFromGuide} onSkip={guide.skip} />)}
      <FirstJelloCelebration visible={celebrating} onDone={finishCelebration} />
      <FloatingProfileCircle top={insets.top + 12} />
      <Modal visible={pickerOpen} transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={() => setPickerOpen(false)}>
        <Pressable accessibilityLabel="Close recipient picker" style={styles.scrim} onPress={() => setPickerOpen(false)} />
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Send to</Text>
            {guide.step === 4 && <Pressable accessibilityRole="button" accessibilityLabel="Skip guide" hitSlop={10} onPress={guide.skip}>
              <Text style={styles.guideSkip}>skip</Text>
            </Pressable>}
          </View>
          {guide.step === 4 && <Text style={styles.guideLine}>
            {friends.length ? 'tap a friend, then hit send ✈️' : 'invite a friend first, then send it their way 💌'}
          </Text>}
          {sharingAvailable === false && (
            <Text style={styles.testingNote}>Video sharing is in testing. Clips can only be shared from test accounts right now.</Text>
          )}
          <View style={styles.search}>
            <SymbolView name="magnifyingglass" tintColor={colors.secondary} size={18} />
            <TextInput value={query} onChangeText={setQuery} placeholder="Search friends" placeholderTextColor={colors.secondary} style={styles.searchInput} />
          </View>
          {friends.length || groups.length ? (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.friendList}>
              {selectedIds.length > 0 && (
                <View style={styles.sameMoment}>
                  <View style={styles.personCopy}>
                    <Text style={styles.personName}>Same Moment</Text>
                    <Text style={styles.username}>Different places. Same moment. Friends get 5 minutes to add theirs.</Text>
                  </View>
                  <Switch value={sameMoment} onValueChange={setSameMoment} accessibilityLabel="Same Moment" />
                </View>
              )}
              {groups.length > 0 && !query.trim() && (
                <>
                  <Text style={styles.sheetSection}>Groups</Text>
                  {groups.map((group) => {
                    const checked = selectedGroupIds.includes(group.id);
                    return (
                      <Pressable key={group.id} accessibilityRole="checkbox" accessibilityState={{ checked }}
                        accessibilityLabel={`${group.name}, ${group.member_count} members`}
                        onPress={() => toggleGroup(group.id)} style={styles.person}>
                        <View style={styles.avatar}><SymbolView name="person.3.fill" tintColor={colors.text} size={18} /></View>
                        <View style={styles.personCopy}>
                          <Text style={styles.personName}>{group.name}</Text>
                          <Text style={styles.username}>{group.member_count} {group.member_count === 1 ? 'member' : 'members'}</Text>
                        </View>
                        <View style={[styles.check, checked && styles.checkOn]}>
                          {checked ? <SymbolView name="checkmark" tintColor="#FFFFFF" size={15} /> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                  {friends.length > 0 && <Text style={styles.sheetSection}>Friends · one Together moment</Text>}
                </>
              )}
              {filtered.map((person) => {
                const checked = selectedIds.includes(person.id);
                return (
                  <Pressable key={person.id} accessibilityRole="checkbox" accessibilityState={{ checked }}
                    onPress={() => toggleRecipient(person.id)} style={styles.person}>
                    <View style={styles.avatar}><Text style={styles.avatarText}>{person.display_name[0]?.toUpperCase()}</Text></View>
                    <View style={styles.personCopy}>
                      <Text style={styles.personName}>{person.display_name}</Text>
                      <Text style={styles.username}>@{person.username}</Text>
                    </View>
                    <View style={[styles.check, checked && styles.checkOn]}>
                      {checked ? <SymbolView name="checkmark" tintColor="#FFFFFF" size={15} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
          {friends.length || groups.length ? (
            <Pressable accessibilityRole="button"
              accessibilityLabel={recipientCount ? `Send to ${recipientCount} ${recipientCount === 1 ? 'recipient' : 'recipients'}` : 'Send. Choose friends or groups first'}
              accessibilityState={{ disabled: busy || !recipientCount }}
              disabled={busy || !recipientCount}
              onPress={() => void send()}
              style={({ pressed }) => [styles.sheetSend, !recipientCount && styles.disabled, pressed && styles.pressedArt]}>
              <Image source={require('../../../assets/images/doodles/paper-plane.png')} tintColor="#FFFFFF" style={styles.sendDoodleLarge} contentFit="contain" />
            </Pressable>
          ) : (
            <View style={styles.noFriends}>
              <Pressable accessibilityRole="button" accessibilityLabel="No friends yet. Open Friends" onPress={openFriendDiscovery}
                style={({ pressed }) => [styles.noFriendsArtButton, pressed && styles.pressedArt]}>
                <Image source={require('../../../assets/images/no-moments/no-friends.png')} style={styles.noFriendsArt} contentFit="contain" />
              </Pressable>
              {guide.step === 4 ? <Pressable accessibilityRole="button" onPress={inviteFromGuide} style={styles.guideInvite}>
                <Text style={styles.guideInviteText}>invite a friend</Text>
              </Pressable> : <Pressable accessibilityRole="button" hitSlop={10} onPress={openFriendDiscovery} style={styles.openFriendsButton}>
                <Text style={styles.openFriends}>Open Friends</Text>
              </Pressable>}
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  cameraScreen: { flex: 1, backgroundColor: '#000000' },
  cameraArea: { flex: 1, minHeight: 0 },
  frame: { flex: 1, overflow: 'hidden', backgroundColor: '#18181A' },
  cameraPreview: { width: '100%', height: '100%', position: 'absolute', left: 0, top: 0 },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '76%', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 14, backgroundColor: '#161619C7' },
  tipIcon: { width: 19, height: 19 },
  tipText: { flexShrink: 1, color: '#FFFFFF', fontSize: 12 },
  previewRecovery: { position: 'absolute', alignSelf: 'center', top: '45%', minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: colors.surface, borderRadius: 14 },
  cameraHeader: {
    position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center',
    experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,0.5), rgba(0,0,0,0))',
  },
  headerGlass: { height: 44, borderRadius: 22, overflow: 'hidden' },
  cameraHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chainPill: { minWidth: 98 },
  friendsPill: { minWidth: 122 },
  friendsPillContent: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 15 },
  headerLabel: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', fontFamily: Platform.OS === 'ios' ? 'ui-rounded' : undefined },
  targetChip: { position: 'absolute', top: 128, alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: '#19191DCC' },
  targetChipText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', fontFamily: roundedLabelFont },
  chainConsent: { position: 'absolute', left: space.lg, right: space.lg, top: 150, minHeight: 74, padding: 12, borderRadius: 18, backgroundColor: '#111114E8', flexDirection: 'row', alignItems: 'center', gap: 12 },
  chainConsentCopy: { flex: 1 },
  chainConsentTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  chainConsentText: { color: '#B5B5BA', fontSize: 12, lineHeight: 16, marginTop: 2 },
  mutedNote: { position: 'absolute', bottom: 172, alignSelf: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#19191DCC' },
  mutedNoteText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  coachAboveShutter: { bottom: 230 },
  coachAboveSend: { bottom: 160 },
  sheetSection: { color: colors.secondary, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 6 },
  guideLine: { color: colors.text, fontSize: 15, fontWeight: '600', marginBottom: 2 },
  guideSkip: { color: colors.secondary, fontSize: 15, fontWeight: '600' },
  guideInvite: { minHeight: 48, borderRadius: 24, backgroundColor: colors.text, paddingHorizontal: 22, justifyContent: 'center' },
  guideInviteText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  testingNote: { color: colors.secondary, fontSize: 13, lineHeight: 18, marginTop: 4 },
  zoomLabel: { position: 'absolute', alignSelf: 'center', bottom: 150, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#19191DCC' },
  zoomLabelText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: Platform.OS === 'ios' ? 'ui-rounded' : undefined },
  topBar: {
    position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: space.lg,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  control: { width: 48, height: 48, borderRadius: 24, overflow: 'hidden' },
  glass: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  glassFallback: { backgroundColor: '#151518B8', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF33' },
  modeRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 28, zIndex: 2 },
  modeItem: { alignItems: 'center', gap: 5, minHeight: 32, justifyContent: 'center' },
  modeText: { color: '#FFFFFF99', fontSize: 13, fontWeight: '700', letterSpacing: 1.6 },
  modeTextOn: { color: '#FFFFFF' },
  modeHidden: { opacity: 0 },
  modeDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'transparent' },
  modeDotOn: { backgroundColor: '#FFFFFF' },
  loopProcessing: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0B0B0C' },
  loopProcessingText: { color: '#FFFFFFCC', fontSize: 15, fontWeight: '600' },
  loopChip: { height: 36, paddingHorizontal: 12, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#00000059' },
  loopChipText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 1.2 },
  bottomBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    experimental_backgroundImage: 'linear-gradient(to top, rgba(0,0,0,0.6), rgba(0,0,0,0))',
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 140,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
  },
  shutterSide: { flexBasis: 0, flexGrow: 1, minWidth: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  flipIcon: { width: 37, height: 37 },
  photoStack: { width: 45, height: 43 },
  photoTile: { width: 36, height: 36, position: 'absolute', borderRadius: 10, overflow: 'hidden', backgroundColor: '#38353B' },
  backTile: { left: 2, top: 2, transform: [{ rotate: '-12deg' }] },
  frontTile: { right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  galleryMark: { color: '#FFFFFF', fontSize: 17, fontFamily: roundedLabelFont },
  shutterWrap: { width: RING_SIZE, height: RING_SIZE, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  ring: { position: 'absolute', left: 0, top: 0, width: RING_SIZE, height: RING_SIZE },
  ringCircle: { position: 'absolute', top: 0, width: RING_SIZE, height: RING_SIZE, borderRadius: HALF, borderWidth: RING_STROKE },
  ringTrack: { left: 0, borderColor: '#FFFFFF59' },
  ringFill: { borderColor: '#FFFFFF' },
  ringHalf: { position: 'absolute', top: 0, width: HALF, height: RING_SIZE, overflow: 'hidden' },
  ringRotor: { position: 'absolute', top: 0, width: RING_SIZE, height: RING_SIZE },
  shutter: {
    width: RING_SIZE, height: RING_SIZE, flexShrink: 0, borderRadius: HALF,
    alignItems: 'center', justifyContent: 'center',
  },
  shutterInner: { width: RING_SIZE - 22, height: RING_SIZE - 22, borderRadius: HALF, backgroundColor: '#FFFFFF' },
  shutterRecording: { width: 32, height: 32, borderRadius: 8, backgroundColor: '#FF3B30' },
  disabled: { opacity: 0.38 },
  recipientPill: { height: 52, flex: 1, borderRadius: 26, overflow: 'hidden' },
  recipientContent: { flex: 1, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
  recipientLabel: { color: '#FFFFFF', fontSize: 15, fontFamily: roundedLabelFont, marginLeft: 10 },
  miniAvatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#3A3A3C', borderWidth: 2, borderColor: '#171719', alignItems: 'center', justifyContent: 'center' },
  avatarOverlap: { marginLeft: -9 },
  miniAvatarText: { color: '#FFFFFF', fontSize: 12, fontFamily: roundedLabelFont },
  sendControl: { width: 56, height: 56, borderRadius: 28, overflow: 'hidden' },
  scrim: { flex: 1, backgroundColor: '#00000066' },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: '72%', backgroundColor: colors.surface,
    borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: space.lg, paddingBottom: 34,
  },
  handle: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: colors.hairline, marginTop: 9, marginBottom: 15 },
  sheetHeader: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: colors.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.4 },
  sheetSend: { alignSelf: 'center', width: 76, height: 76, borderRadius: 38, marginTop: 10, ...paperActionSurface, alignItems: 'center', justifyContent: 'center' },
  sendDoodleLarge: { width: 38, height: 38 },
  sameMoment: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  search: { height: 48, borderRadius: 16, backgroundColor: colors.raised, paddingHorizontal: 15, marginVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 9 },
  searchInput: { flex: 1, height: '100%', color: colors.text, fontSize: 16 },
  friendList: { paddingBottom: 30 },
  person: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.text, fontSize: 17, fontFamily: roundedLabelFont },
  personCopy: { flex: 1 },
  personName: { color: colors.text, fontSize: 16, fontWeight: '600' },
  username: { color: colors.secondary, fontSize: 13, fontFamily: roundedLabelFont, marginTop: 2 },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: colors.secondary, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.text, borderColor: colors.text },
  noFriends: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 14, paddingBottom: 150 },
  noFriendsArtButton: { width: '44%', maxWidth: 170, alignItems: 'center' },
  noFriendsArt: { width: '100%', aspectRatio: 720 / 801 },
  pressedArt: { opacity: 0.72, transform: [{ scale: 0.98 }] },
  openFriendsButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  openFriends: { ...paperActionText, color: colors.text, fontSize: 16 },
  permission: { flex: 1, paddingHorizontal: 32, justifyContent: 'center', alignItems: 'center', gap: 16 },
  permissionTitle: { color: colors.text, fontSize: 31, fontFamily: roundedLabelFont, textAlign: 'center' },
  permissionCopy: { color: colors.secondary, fontSize: 16, fontFamily: roundedLabelFont, textAlign: 'center' },
  permissionButton: { marginTop: 8, ...paperActionSurface, paddingHorizontal: 26, height: 52, borderRadius: 26, justifyContent: 'center' },
  permissionButtonText: { ...paperActionText, color: '#FFFFFF', fontSize: 17 },
});
