import { GlassCapsule } from '@/components/GlassCapsule';
import { INK_GLASS } from '@/components/thread/ui';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useMicrophonePermissions, type CameraType } from 'expo-camera';
import { File as FsFile } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import Animated, {
  cancelAnimation, Easing, FadeIn, FadeOut, SlideInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen } from '@/components/Screen';
import { useCameraSession } from '@/features/jello/useCameraSession';
import { useCameraAccess } from '@/features/jello/useCameraAccess';
import { useCameraZoom } from '@/features/jello/useCameraZoom';
import { useAuth } from '@/features/auth/AuthProvider';
import { useFirstJelloGuide } from '@/features/onboarding/firstJelloGuide';
import { shareInviteLink } from '@/features/invites/shareInvite';
import { CoachMark } from '@/components/CoachMark';
import { FirstJelloCelebration } from '@/components/FirstJelloCelebration';
import { FloatingProfileCircle } from '@/components/MainTabHeader';
import { listFriends, type Friend } from '@/features/jello/api';
import { listMyChains, type Chain } from '@/features/chains/api';
import { summaryCanAdd, withMyMomentSent } from '@/features/chains/rules';
import { videoSharingAvailable } from '@/features/clips/api';
import { CLIP_MAX_MS, clipMediaAvailable, clipPoster, ClipMediaUnavailableError, LOOP_SOURCE_MS, loopAvailable, makeLoop, prepareClip,
  type ClipPoster, type PreparedClip, sceneBrightness, sceneBrightnessAvailable } from '@/features/clips/media';
import { clipQueueErrorMessage, enqueueClip, type ClipDestinations } from '@/features/clips/outbox';
import { markSharedToday } from '@/features/notifications/dailyReminder';
import { track } from '@/lib/analytics';
import { colors, roundedLabelFont, space, paperActionText, paperActionSurface } from '@/theme/tokens';

// expo-video players are native objects; setting a property is the documented way to control them.
const setPlayerMuted = (player: VideoPlayer, value: boolean) => { player.muted = value; };

function GlassControl({ children, tint = '#08080A88' }: PropsWithChildren<{ tint?: string }>) {
  return <View style={styles.glass}>
    <GlassCapsule interactive tintColor={tint} />
    {children}
  </View>;
}

/** A new camera Thread is named after the friends in it: "Ana", "Ana & Ben", "Ana, Ben & 2 more". */
function threadTitle(names: string[]) {
  const first = names.map((name) => name.trim().split(/\s+/)[0] || name);
  if (first.length <= 1) return first[0] ?? 'Our Thread';
  if (first.length === 2) return `${first[0]} & ${first[1]}`;
  return `${first[0]}, ${first[1]} & ${first.length - 2} more`;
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
  // Same framing as the live camera (fills the frame), so the preview looks exactly like what you shot.
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />;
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

const isDarkHour = () => { const hour = new Date().getHours(); return hour >= 19 || hour < 6; };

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
  const pendingStop = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const progress = useSharedValue(0);
  const [galleryPreview, setGalleryPreview] = useState<string>();
  const [friends, setFriends] = useState<Friend[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // Send to: one of your Thread cards, or friends (which starts a new Thread with them).
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const { previewActive, previewFailed, cameraReady, sessionKey, restartPreview, onCameraReady, onMountError } =
    useCameraSession(Boolean(permission?.granted && !captured));
  const { session } = useAuth();
  const userId = session?.user.id;
  const queryClient = useQueryClient();
  const guide = useFirstJelloGuide(userId);
  const { data: myThreads = [] } = useQuery({ queryKey: ['chains', userId], queryFn: listMyChains, enabled: Boolean(userId), staleTime: 15_000 });
  // Only Threads you can add to right now: joined, not added yet, a spot free.
  const threads = myThreads.filter(summaryCanAdd);
  const { data: sharingAvailable } = useQuery({
    queryKey: ['video-sharing', userId],
    queryFn: videoSharingAvailable,
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
  });
  // ?group=<id> preselects a group; ?together=<session> adds your clip to that Together moment;
  // ?reply=<post> replies to a group clip.
  const { together: contributeTo, reply: replyTo, chain: chainId } =
    useLocalSearchParams<{ together?: string; reply?: string; chain?: string }>();
  const directTarget = Boolean(contributeTo || replyTo || chainId);
  const selectedThread = threads.find((item) => item.id === selectedThreadId);
  const pickedFriends = friends.filter((person) => selectedIds.includes(person.id));
  const recipientCount = selectedThread ? 1 : pickedFriends.length;
  // What the send bar says: the Thread you picked, or the friends you picked.
  const recipientNames = selectedThread ? selectedThread.title : pickedFriends.map((person) => person.display_name).join(', ');
  const [celebrating, setCelebrating] = useState(false);
  const { zoom, factor: zoomFactor, label: zoomLabel, pinch, labelStyle: zoomLabelStyle, resetZoom, setZoomFactor } = useCameraZoom(previewActive && !captured);
  // Light: the flashlight on the back camera; on the selfie camera the screen edges glow like a ring light.
  const [light, setLight] = useState(false);
  const selfieLight = light && facing === 'front' && !captured;
  // The light button only appears when it's dark. Builds with sceneBrightness read the camera's
  // live exposure (EV100) every 1.5 s, with a gap between on/off so it doesn't flicker; older
  // builds fall back to evening hours by the phone's clock.
  const [dark, setDark] = useState(() => !sceneBrightnessAvailable() && isDarkHour());
  useEffect(() => {
    if (!cameraReady || captured) return;
    const check = () => {
      if (!sceneBrightnessAvailable()) { setDark(isDarkHour()); return; }
      const ev = sceneBrightness(facing === 'front');
      if (ev === null) return;
      setDark((was) => (was ? ev < 6 : ev < 4.5));
    };
    const timer = setInterval(check, 1500);
    return () => clearInterval(timer);
  }, [cameraReady, captured, facing]);
  // Zoom buttons stay hidden at 1x; zooming shows them, and they fade out 2.5 s after the last change.
  const [idleZoom, setIdleZoom] = useState(1);
  useEffect(() => {
    if (zoomFactor <= 1.05) return;
    const timer = setTimeout(() => setIdleZoom(zoomFactor), 2500);
    return () => clearTimeout(timer);
  }, [zoomFactor]);
  const zoomShown = zoomFactor > 1.05 && idleZoom !== zoomFactor;
  const recordMuted = !micPermission?.granted;

  useFocusEffect(
    useCallback(() => {
      listFriends().then(setFriends).catch(() => setFriends([]));
    }, []),
  );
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

  // iOS sometimes fails the first recording on a camera session that was just rebuilt (after
  // another screen or a preview playback). Rebuild once and record again by itself; ask only if
  // that fails too.
  const [retryRecording, setRetryRecording] = useState(false);
  const retriedRecording = useRef(false);
  const startRecording = async () => {
    const currentCamera = camera.current;
    if (busy || recordingRef.current || !currentCamera || !cameraReady) return;
    if (!clipMediaAvailable()) {
      Alert.alert('Update needed', new ClipMediaUnavailableError().message);
      return;
    }
    // Ask for the microphone the first time someone records. If they say no, clips are silent.
    if (micPermission && !micPermission.granted && micPermission.canAskAgain) {
      const answer = await requestMicPermission().catch(() => null);
      if (answer?.granted) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    recordingRef.current = true;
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
      // Native recording and the visual ring share the same deadline. This timer is a
      // JS-side backup for devices that delay the animation completion callback.
      pendingStop.current = setTimeout(stopAtRingEnd, ringMs);
      const result = await pending;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      if (!result?.uri) throw new Error('Recording produced no file');
      retriedRecording.current = false;
      setGalleryPreview(undefined);
      accept(result.uri, 'camera');
    } catch (error) {
      if (__DEV__) console.warn('[JelloCamera] Recording failed:', error);
      restartPreview();
      progress.set(0);
      if (!retriedRecording.current) {
        retriedRecording.current = true;
        setRetryRecording(true);
      } else {
        retriedRecording.current = false;
        Alert.alert('Couldn’t record', 'Wait for the camera preview, then try again.');
      }
    } finally {
      if (pendingStop.current) clearTimeout(pendingStop.current);
      pendingStop.current = undefined;
      recordingRef.current = false;
      setRecording(false);
      cancelAnimation(progress);
      progress.set(0);
    }
  };
  const retryNow = useEffectEvent(() => { void startRecording(); });
  useEffect(() => {
    if (!retryRecording || !cameraReady || recording) return;
    // Give the rebuilt session a moment to start delivering frames before recording again.
    const timer = setTimeout(() => { setRetryRecording(false); retryNow(); }, 350);
    return () => clearTimeout(timer);
  }, [retryRecording, cameraReady, recording]);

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
        allowsEditing: false,
        quality: 1,
      });
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      // Only videos that are already 3 seconds or shorter (small rounding allowance). No trimming.
      if (!asset.duration || asset.duration > CLIP_MAX_MS + 150) {
        Alert.alert('Too long', 'Choose a video that’s 3 seconds or shorter.');
        return;
      }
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
  const finishCelebration = useCallback(() => setCelebrating(false), []);
  const openFriendDiscovery = () => {
    setPickerOpen(false);
    router.push('/friend-discovery');
  };
  // A clip goes into one Thread: picking a card clears friends, picking friends clears the card.
  const pickThread = (id: string) => {
    setSelectedThreadId((current) => (current === id ? null : id));
    setSelectedIds([]);
    void Haptics.selectionAsync().catch(() => undefined);
  };
  const toggleRecipient = (id: string) => {
    setSelectedThreadId(null);
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (current.length >= 9) {
        Alert.alert('Up to 9 friends', 'A Thread fits you and 9 friends.');
        return current;
      }
      return [...current, id];
    });
    void Haptics.selectionAsync().catch(() => undefined);
  };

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
            ? { chainId, chainExportAllowed: true, chainCaptureMode: captured.mode }
          : selectedThread
            ? { chainId: selectedThread.id, chainExportAllowed: true, chainCaptureMode: captured.mode }
            : {
                threadStart: { friendIds: pickedFriends.map((person) => person.id), title: threadTitle(pickedFriends.map((person) => person.display_name)) },
                chainCaptureMode: captured.mode,
              };
      await enqueueClip(clip, poster, destinations);
      // Show the Thread as it will be (your slot filled, ready to pass) while the clip uploads.
      const sentTo = destinations.chainId;
      if (sentTo && userId) {
        queryClient.setQueryData<Chain | null>(['chain', sentTo], (old) => (old ? withMyMomentSent(old) : old));
      }
      void markSharedToday();
      restartPreview();
      setCaptured(null);
      preparation.current = null;
      setSelectedIds([]);
      const sentThread = selectedThread?.id;
      setSelectedThreadId(null);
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
      // Your clip lives in a Thread now: open that card, or the feed where the new one will appear.
      if (sentThread) router.navigate({ pathname: '/chains/[id]', params: { id: sentThread } });
      else router.navigate('/(tabs)/moments');
      if (guide.completeFirstSend()) setCelebrating(true);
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

  const targetLabel = contributeTo ? 'Adding to your Together moment' : replyTo ? 'Replying with a clip' : chainId ? 'Your spot is held for 10 minutes' : null;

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
                facing={facing} mirror={facing === 'front'} mode="video" zoom={zoom} enableTorch={light && facing === 'back'}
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
              ) : null}
            </View>
            {selfieLight && <View pointerEvents="none" style={styles.ringLight} />}
            {!captured && zoomShown && <View style={[styles.zoomRow, { bottom: Math.max(insets.bottom, space.md) + 72 + RING_SIZE + 66 }]}>
              {[1, 2, 3].map((value) => {
                const on = value === 1 ? zoomFactor < 1.5 : value === 2 ? zoomFactor >= 1.5 && zoomFactor < 2.5 : zoomFactor >= 2.5;
                return <Pressable key={value} accessibilityRole="button" accessibilityLabel={`Zoom ${value}x`} hitSlop={4}
                  onPress={() => setZoomFactor(value)} style={[styles.zoomChip, on && styles.zoomChipOn]}>
                  <Text style={[styles.zoomChipText, on && styles.zoomChipTextOn]}>{on ? zoomLabel : `${value}`}</Text>
                </Pressable>;
              })}
            </View>}
            {targetLabel && <View pointerEvents="none" style={styles.targetChip}><Text style={styles.targetChipText}>{targetLabel}</Text></View>}
            {!captured && <Animated.View pointerEvents="none" style={[styles.zoomLabel, zoomLabelStyle]}>
              <Text accessibilityLiveRegion="polite" style={styles.zoomLabelText}>{zoomLabel}</Text>
            </Animated.View>}
            {recordMuted && !captured && micPermission && !micPermission.canAskAgain && (
              <View pointerEvents="none" style={styles.mutedNote}><Text style={styles.mutedNoteText}>Recording without sound</Text></View>
            )}
          </View>
        </GestureDetector>
        <View pointerEvents="box-none" style={[styles.cameraHeader, { height: insets.top + 58, paddingTop: insets.top + 12 }]}>
          {(dark || light) && !captured && <Pressable accessibilityRole="switch" accessibilityState={{ checked: light }}
              accessibilityLabel={facing === 'front' ? 'Selfie light' : 'Flashlight'} hitSlop={6}
              onPress={() => setLight((value) => !value)} style={[styles.headerGlass, styles.lightButton, { top: insets.top + 12 }]}>
              <GlassControl><View style={styles.lightInner}><SymbolView name={light ? 'bolt.fill' : 'bolt.slash.fill'} tintColor={light ? '#FFD60A' : '#FFFFFF'} size={18} /></View></GlassControl>
            </Pressable>}
          <View style={styles.cameraHeaderRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Start a Jello Thread" onPress={() => router.push({ pathname: '/chains/new', params: { mode: 'self' } })} style={[styles.headerGlass, styles.chainPill]}>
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
          {/* The shutter and send button sit dead center no matter what is beside them. */}
          {!captured && <>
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
              <View style={styles.shutterGap} />
              <Pressable accessibilityRole="button" accessibilityLabel="Switch camera"
                disabled={busy || recording} onPress={() => {
                  restartPreview();
                  resetZoom();
                  setFacing((value) => value === 'back' ? 'front' : 'back');
                }}
                style={styles.shutterSide}>
                <Image source={flipIcon} style={styles.flipIcon} />
              </Pressable>
          </>}
          <View pointerEvents="box-none" style={[styles.centerSlot, { paddingBottom: Math.max(insets.bottom, space.md) + 72 }]}>
            {captured ? (pickerOpen ? null : 
            <Pressable accessibilityRole="button" disabled={busy}
              accessibilityLabel={directTarget ? 'Send clip' : recipientCount ? `Send to ${recipientCount} ${recipientCount === 1 ? 'recipient' : 'recipients'}` : 'Send, choose who gets it'}
              onPress={() => void send()} style={[styles.sendControl, busy && styles.disabled]}>
              <View style={styles.glass}>
                <GlassCapsule interactive clear />
                <SymbolView name="arrow.up" tintColor="#FFFFFF" size={30} weight="semibold" />
              </View>
            </Pressable>
            ) : (
              <View style={styles.shutterWrap}>
                <ProgressRing progress={progress} />
                <Pressable accessibilityRole="button"
                  accessibilityLabel={recording ? 'Stop recording' : mode === 'loop' ? 'Record a Loop' : 'Record a 3-second clip'}
                  accessibilityState={{ busy: recording }}
                  disabled={busy || !cameraReady}
                  onPress={() => { if (!recording) void startRecording(); }}
                  style={[styles.shutter, (busy || !cameraReady) && styles.disabled]}>
                  <View style={[styles.shutterInner, recording && styles.shutterRecording]} />
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </View>
      {guide.step === 1 && !captured && !recording && <CoachMark style={styles.coachAboveShutter}
        text="this is your camera 🎥 record 3 seconds of your day, your people add theirs"
        actionLabel="next" onAction={() => guide.goTo(2)} onSkip={guide.skip} />}
      {guide.step === 2 && !captured && !recording && <CoachMark style={styles.coachAboveShutter}
        text="tap to record your first 3 seconds" onSkip={guide.skip} />}
      {guide.step === 3 && captured && !directTarget && (friends.length || threads.length
        ? <CoachMark style={styles.coachAboveSend} arrow="left" text="now pick who gets it" onSkip={guide.skip} />
        : <CoachMark style={styles.coachAboveSend} text="no friends here yet. invite one to send it to 💌"
          actionLabel="invite a friend" onAction={inviteFromGuide} onSkip={guide.skip} />)}
      <FirstJelloCelebration visible={celebrating} onDone={finishCelebration} />
      <Modal visible={pickerOpen} transparent animationType="none" onRequestClose={() => setPickerOpen(false)}>
        {/* Only the sheet slides; the send button stays exactly where it was on the camera. */}
        <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(200)} style={styles.scrim}>
          <Pressable accessibilityLabel="Close recipient picker" style={StyleSheet.absoluteFill} onPress={() => setPickerOpen(false)} />
        </Animated.View>
        <Animated.View entering={reduceMotion ? undefined : SlideInDown.duration(280)} style={styles.sheet}>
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
          {friends.length || threads.length ? (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.friendList}>
              {threads.length > 0 && !query.trim() && (
                <>
                  <Text style={styles.sheetSection}>Your Threads</Text>
                  {threads.map((item) => {
                    const checked = selectedThreadId === item.id;
                    return (
                      <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ checked }}
                        accessibilityLabel={`${item.title}, ${item.contribution_count} of ${item.target_count} moments`}
                        onPress={() => pickThread(item.id)} style={styles.person}>
                        <View style={styles.avatar}><SymbolView name="square.stack.fill" tintColor={colors.text} size={17} /></View>
                        <View style={styles.personCopy}>
                          <Text numberOfLines={1} style={styles.personName}>{item.title}</Text>
                          <Text style={styles.username}>{item.contribution_count} of {item.target_count} moments</Text>
                        </View>
                        <View style={[styles.check, checked && styles.checkOn]}>
                          {checked ? <SymbolView name="checkmark" tintColor="#FFFFFF" size={15} /> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                  {friends.length > 0 && <Text style={styles.sheetSection}>Start a new Thread with</Text>}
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
          {friends.length || threads.length ? null : (
            <View style={styles.noFriends}>
              <Pressable accessibilityRole="button" accessibilityLabel="No friends yet. Open Friends" onPress={openFriendDiscovery}
                style={({ pressed }) => [styles.noFriendsArtButton, pressed && styles.pressedArt]}>
                <Image source={require('../../../assets/images/no-moments/no-friends.png')} style={styles.noFriendsArt} contentFit="contain" />
              </Pressable>
              {guide.step === 4 ? <Pressable accessibilityRole="button" onPress={inviteFromGuide} style={styles.guideInvite}>
                <GlassCapsule interactive tintColor={INK_GLASS} />
                <Text style={styles.guideInviteText}>invite a friend</Text>
              </Pressable> : <Pressable accessibilityRole="button" hitSlop={10} onPress={openFriendDiscovery} style={styles.openFriendsButton}>
                <Text style={styles.openFriends}>Open Friends</Text>
              </Pressable>}
            </View>
          )}
        </Animated.View>
        {/* One send control at a time: it appears only once someone is picked, and names who gets it. */}
        {recipientCount > 0 && (
          <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(160)} exiting={reduceMotion ? undefined : FadeOut.duration(120)}
            style={[styles.sendBarWrap, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Send to ${recipientNames}`}
              disabled={busy} onPress={() => void send()}
              style={({ pressed }) => [styles.sendBar, pressed && styles.sendBarPressed]}>
              <GlassCapsule interactive />
              <Text numberOfLines={1} style={styles.sendBarNames}>{recipientNames}</Text>
              <View style={styles.sendBarArrow}>
                <GlassCapsule interactive />
                {busy ? <ActivityIndicator color="#FFFFFF" /> : <SymbolView name="arrow.up" tintColor="#FFFFFF" size={22} weight="bold" />}
              </View>
            </Pressable>
          </Animated.View>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  cameraScreen: { flex: 1, backgroundColor: '#000000' },
  cameraArea: { flex: 1, minHeight: 0 },
  frame: { flex: 1, overflow: 'hidden', backgroundColor: '#18181A' },
  cameraPreview: { width: '100%', height: '100%', position: 'absolute', left: 0, top: 0 },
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
  mutedNote: { position: 'absolute', bottom: 172, alignSelf: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#19191DCC' },
  mutedNoteText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  coachAboveShutter: { bottom: 230 },
  coachAboveSend: { bottom: 160 },
  sheetSection: { color: colors.secondary, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 6 },
  guideLine: { color: colors.text, fontSize: 15, fontWeight: '600', marginBottom: 2 },
  guideSkip: { color: colors.secondary, fontSize: 15, fontWeight: '600' },
  guideInvite: { minHeight: 48, borderRadius: 24, overflow: 'hidden', paddingHorizontal: 22, justifyContent: 'center' },
  guideInviteText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  testingNote: { color: colors.secondary, fontSize: 13, lineHeight: 18, marginTop: 4 },
  // Warm white frame around the preview: lights a face in the dark on the selfie camera.
  ringLight: { ...StyleSheet.absoluteFill, borderWidth: 30, borderColor: '#FFF6E8', borderRadius: 38, shadowColor: '#FFF6E8', shadowOpacity: 1, shadowRadius: 24 },
  lightButton: { width: 44, position: 'absolute', right: 16 },
  lightInner: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  zoomRow: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', gap: 6, padding: 4, borderRadius: 20, backgroundColor: '#00000040' },
  zoomChip: { minWidth: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  zoomChipOn: { backgroundColor: '#00000066' },
  zoomChipText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  zoomChipTextOn: { color: '#FFD60A', fontSize: 13 },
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
  modeText: { color: '#FFFFFFCC', fontSize: 13, fontWeight: '700', letterSpacing: 1.6 },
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
  shutterGap: { width: RING_SIZE, height: RING_SIZE, flexShrink: 0 },
  centerSlot: { ...StyleSheet.absoluteFill, paddingTop: space.md, alignItems: 'center', justifyContent: 'center' },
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
  sendControl: { width: RING_SIZE, height: RING_SIZE, borderRadius: RING_SIZE / 2, overflow: 'hidden' },
  scrim: { flex: 1, backgroundColor: '#00000066' },
  sendBarWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.md, paddingTop: 10 },
  sendBar: { height: 64, borderRadius: 32, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', paddingLeft: 24, paddingRight: 7, gap: 12 },
  sendBarPressed: { opacity: 0.8 },
  sendBarNames: { flex: 1, color: '#FFFFFF', fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  // A second, nested glass layer with a fine rim so the circle reads clearly inside the bar.
  sendBarArrow: { width: 50, height: 50, borderRadius: 25, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF8C', alignItems: 'center', justifyContent: 'center' },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: '72%', backgroundColor: colors.surface,
    borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: space.lg, paddingBottom: 34,
  },
  handle: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: colors.hairline, marginTop: 9, marginBottom: 15 },
  sheetHeader: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: colors.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.4 },
  sendDoodleLarge: { width: 38, height: 38 },
  sameMoment: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  search: { height: 48, borderRadius: 16, backgroundColor: colors.raised, paddingHorizontal: 15, marginVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 9 },
  searchInput: { flex: 1, height: '100%', color: colors.text, fontSize: 16 },
  friendList: { paddingBottom: 150 }, // room for the send button floating over the list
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
