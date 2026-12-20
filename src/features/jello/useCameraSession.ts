import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

export function useCameraSession(shouldPreview: boolean) {
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [cameraReady, setCameraReady] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);
  const activeSessionKey = useRef(0);
  const previewActive = shouldPreview && focused && foreground;

  const restartPreview = useCallback(() => {
    setCameraReady(false);
    setPreviewFailed(false);
    activeSessionKey.current += 1;
    setSessionKey(activeSessionKey.current);
  }, []);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => {
      setFocused(false);
      restartPreview();
    };
  }, [restartPreview]));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state !== 'active') restartPreview();
    });
    return () => subscription.remove();
  }, [restartPreview]);

  useEffect(() => {
    if (!previewActive || cameraReady || previewFailed) return;
    const timer = setTimeout(() => setPreviewFailed(true), 5000);
    return () => clearTimeout(timer);
  }, [previewActive, cameraReady, previewFailed, sessionKey]);

  return {
    previewActive,
    previewFailed,
    sessionKey,
    cameraReady: previewActive && cameraReady && !previewFailed,
    restartPreview,
    onCameraReady: () => {
      if (sessionKey !== activeSessionKey.current) return;
      setCameraReady(true);
      setPreviewFailed(false);
    },
    onMountError: ({ message }: { message: string }) => {
      if (sessionKey !== activeSessionKey.current) return;
      if (__DEV__) console.warn('[JelloCamera] Preview failed:', message);
      setCameraReady(false);
      setPreviewFailed(true);
    },
  };
}
