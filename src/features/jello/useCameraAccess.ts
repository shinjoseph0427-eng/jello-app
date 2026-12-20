import { useCameraPermissions } from 'expo-camera';
import { useEffect, useRef } from 'react';
import { Alert, AppState, Linking } from 'react-native';

export function useCameraAccess() {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const requesting = useRef(false);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !requesting.current) {
        void getPermission().catch(() => undefined);
      }
    });
    return () => subscription.remove();
  }, [getPermission]);

  const requestAccess = async () => {
    if (!permission || requesting.current) return;
    requesting.current = true;
    try {
      if (permission.canAskAgain) await requestPermission();
      else await Linking.openSettings();
    } catch {
      Alert.alert('Camera access unavailable', 'Open Settings and check the camera permission for Jello.');
    } finally {
      requesting.current = false;
    }
  };

  return {
    permission,
    requestAccess,
    actionLabel: permission?.canAskAgain === false ? 'Open Settings' : 'Allow Camera',
  };
}
