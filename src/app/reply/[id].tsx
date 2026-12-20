import {
  CameraView,
  type CameraType,
} from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { MomentComposition } from '@/components/MomentComposition';
import { widgetFrame, widgetSideRatio } from '@/theme/widgetFrame';
import { AddYourSideButton } from '@/components/AddYourSideButton';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen } from '@/components/Screen';
import { useCameraSession } from '@/features/jello/useCameraSession';
import { useCameraAccess } from '@/features/jello/useCameraAccess';
import { momentsQuery } from '@/features/jello/momentsQuery';
import { preparePhoto, type PreparedPhoto, type PhotoRef } from '@/features/jello/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { enqueueReply, photoQueueErrorMessage } from '@/features/jello/photoOutbox';
import { colors, radius, space, paperActionText, neutralActionSurface } from '@/theme/tokens';
import { isFullScreenPhoto } from '@/features/jello/momentKinds';

export default function ReplyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width, height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const frameSize = Math.min(width - space.md * 2, Math.max(0, height - top - bottom - 160), 560);
  const frameStyle = [styles.frame, { width: frameSize }];
  const { session } = useAuth();
  const lookup = useQuery({
    ...momentsQuery(session?.user.id),
    select: (moments) => moments.find((item) => item.id === id) ?? null,
  });
  const incomingUri = lookup.data?.side_one_url;
  const incomingName = lookup.data?.other_display_name;
  const momentLayout = lookup.data?.layout ?? 'full';
  const hasTemplate = momentLayout !== 'full';
  const canReply = Boolean(hasTemplate && session && incomingUri && lookup.data?.responder_id === session.user.id
    && lookup.data?.status === 'waiting_for_friend');
  const camera = useRef<CameraView>(null);
  const preparedPhoto = useRef<Promise<PreparedPhoto> | null>(null);
  const { permission, requestAccess, actionLabel } = useCameraAccess();
  const [facing, setFacing] = useState<CameraType>('back');
  const captureInFlight = useRef(false);
  const [composing, setComposing] = useState(false);
  const [photo, setPhoto] = useState<PhotoRef | null>(null);
  const [busy, setBusy] = useState(false);
  const { previewActive, previewFailed, cameraReady, sessionKey, restartPreview, onCameraReady, onMountError } =
    useCameraSession(Boolean(canReply && permission?.granted && !photo && composing));

  const capture = async () => {
    const currentCamera = camera.current;
    if (busy || captureInFlight.current || !currentCamera || !cameraReady) return;
    captureInFlight.current = true;
    setBusy(true);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      const next = await currentCamera.takePictureAsync({ quality: 0.8 });
      if (next) {
        setPhoto(next);
        const preparation = preparePhoto(next, widgetSideRatio(momentLayout));
        void preparation.catch(() => undefined);
        preparedPhoto.current = preparation;
      }
    } catch (error) {
      if (__DEV__) console.warn('[JelloCamera] Capture failed:', error);
      restartPreview();
      Alert.alert('Could not take photo', 'Wait for the camera preview, then try again.');
    } finally {
      captureInFlight.current = false;
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!photo || !id || !canReply || captureInFlight.current) return;
    if (!lookup.data || Date.parse(lookup.data.expires_at) <= Date.now()) {
      Alert.alert('This Moment has expired');
      void lookup.refetch();
      return;
    }
    captureInFlight.current = true;
    setBusy(true);
    try {
      if (!await enqueueReply(id, photo, preparedPhoto.current ?? undefined)) {
        throw new Error('Could not save the photo to the send queue.');
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      router.replace('/moments');
    } catch (error) {
      preparedPhoto.current = null;
      Alert.alert('Photo could not be queued', photoQueueErrorMessage(error));
    } finally {
      captureInFlight.current = false;
      setBusy(false);
    }
  };

  if (lookup.isLoading) {
    return <Screen><View style={styles.center}><ActivityIndicator color={colors.text} /></View></Screen>;
  }

  if (!canReply) {
    if (lookup.data && isFullScreenPhoto(lookup.data)) {
      return <Redirect href={{ pathname: '/moments', params: { momentId: lookup.data.id } }} />;
    }
    return (
      <Screen>
        <View style={styles.center}>
          <Text style={styles.title}>{lookup.isError ? 'Could not load this Moment' : 'This Moment is unavailable'}</Text>
          <Pressable accessibilityRole="button" style={styles.primary}
            onPress={() => lookup.isError ? void lookup.refetch() : router.replace('/moments')}>
            <Text style={styles.primaryText}>{lookup.isError ? 'Try again' : 'Back to Thread'}</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  if (!composing) {
    return <Screen>
      <View style={styles.previewHeader}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.back()} style={styles.iconButton}>
          <SymbolView name="xmark" tintColor={colors.text} size={18} />
        </Pressable>
        <Text style={styles.headerTitle}>{incomingName ?? 'Shared with you'}</Text>
      </View>
      <View style={frameStyle}>
        <MomentComposition first={{ uri: incomingUri }} layout={momentLayout} reserveSecond={hasTemplate} />
      </View>
      <View style={styles.previewActions}>
        <AddYourSideButton onPress={() => setComposing(true)} />
      </View>
    </Screen>;
  }

  if (!permission?.granted) {
    return (
      <Screen ambient="mesh">
        <View style={styles.center}>
          <Text style={styles.title}>Finish their moment.</Text>
          <Text style={styles.copy}>Camera access is needed to add your photo.</Text>
          <Pressable disabled={!permission} onPress={() => void requestAccess()} style={styles.primary}>
            <Text style={styles.primaryText}>{actionLabel}</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const cameraPreview = !photo && previewActive ? (
    <>
      <CameraView key={sessionKey} ref={camera} style={styles.cameraPreview} facing={facing} mirror={facing === 'front'} mode="picture"
        pictureSize={Platform.OS === 'ios' ? '1280x720' : undefined}
        onCameraReady={onCameraReady} onMountError={onMountError} />
      {previewFailed && <Pressable accessibilityRole="button"
        onPress={restartPreview} style={styles.previewRecovery}>
        <Text style={{ color: colors.text }}>Restart camera</Text>
      </Pressable>}
    </>
  ) : null;

  return (
    <Screen ambient={photo ? true : 'mesh'}>
      <View style={frameStyle}>
        {incomingUri ? (
          <MomentComposition
            first={{ uri: incomingUri }}
            second={photo ? { uri: photo.uri } : undefined}
            layout={momentLayout}
            reserveSecond
            secondPreview={cameraPreview}
          />
        ) : cameraPreview}
      </View>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Close"
          onPress={() => router.back()}
          style={styles.iconButton}
        >
          <SymbolView name="xmark" tintColor={colors.text} size={18} />
        </Pressable>
        <View style={styles.namePill}>
          <Text style={styles.headerTitle}>{incomingName ?? 'Reply'}</Text>
        </View>
        {!photo ? (
          <Pressable
            accessibilityLabel="Switch camera"
            onPress={() => {
                  if (captureInFlight.current) return;
                  restartPreview();
                  setFacing((value) => value === 'back' ? 'front' : 'back');
                }}
            style={styles.iconButton}
          >
            <SymbolView
              name="arrow.triangle.2.circlepath.camera"
              tintColor={colors.text}
              size={19}
            />
          </Pressable>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>
      <View style={styles.bottom}>
        {photo ? (
          <View style={styles.actions}>
            <Pressable
              accessibilityLabel="Retake photo"
              disabled={busy}
              onPress={() => {
                restartPreview();
                setPhoto(null);
                preparedPhoto.current = null;
              }}
              style={styles.iconAction}
            >
              <SymbolView name="arrow.counterclockwise" tintColor={colors.text} size={21} />
            </Pressable>
            <Pressable
              accessibilityLabel="Send your photo"
              disabled={busy}
              onPress={finish}
              style={styles.sendAction}
            >
              <SymbolView name="arrow.up" tintColor="#FFFFFF" size={23} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            accessibilityLabel="Take photo"
            disabled={busy || !cameraReady}
            onPress={() => void capture()}
            style={styles.shutter}
          >
            <View style={styles.shutterInner} />
          </Pressable>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cameraPreview: { width: '100%', height: '100%', position: 'absolute', left: 0, top: 0 },
  previewRecovery: { position: 'absolute', alignSelf: 'center', top: '45%', minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: colors.surface, borderRadius: 14 },
  previewHeader: { minHeight: 54, flexDirection: 'row', gap: 12, alignItems: 'center', paddingHorizontal: space.md },
  previewActions: { padding: space.lg, alignItems: 'center' },
  header: {
    position: 'absolute',
    top: 12,
    left: space.lg,
    right: space.lg,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#161619C7',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FFFFFF2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: { width: 46 },
  namePill: {
    minHeight: 38,
    borderRadius: 19,
    backgroundColor: '#161619B8',
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  frame: { ...widgetFrame, marginVertical: 'auto' },
  side: { flex: 1, overflow: 'hidden', backgroundColor: colors.raised },
  splitVertical: {
    position: 'absolute',
    left: '50%',
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: '#FFFFFF70',
  },
  splitHorizontal: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#FFFFFF70',
  },
  bottom: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    bottom: 22,
    zIndex: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  copy: { color: colors.text, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  shutter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    padding: 6,
    backgroundColor: '#0000002B',
  },
  shutterInner: { flex: 1, borderRadius: 32, backgroundColor: '#FFFFFF' },
  actions: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconAction: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#161619D6',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FFFFFF2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendAction: {
    width: 60,
    height: 60,
    borderRadius: 30,
    ...neutralActionSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: {
    minHeight: 52,
    borderRadius: radius.pill,
    ...neutralActionSurface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  primaryText: { ...paperActionText, color: '#FFFFFF', fontSize: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  title: { color: colors.text, fontSize: 30, fontWeight: '800' },
});
