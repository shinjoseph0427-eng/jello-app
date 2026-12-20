import { Camera } from 'expo-camera';
import * as Contacts from 'expo-contacts';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';

// One reading of every permission Jello uses, shared by onboarding and Settings.
// 'blocked' = the OS won't show its prompt again; only the Settings app can change it.
export type PermissionState = 'unknown' | 'granted' | 'ask' | 'blocked';

type Reading = { granted: boolean; canAskAgain: boolean };
const toState = (p: Reading): PermissionState => p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked';

export function useAppPermissions() {
  const [camera, setCamera] = useState<PermissionState>('unknown');
  const [microphone, setMicrophone] = useState<PermissionState>('unknown');
  const [notifications, setNotifications] = useState<PermissionState>('unknown');
  const [contacts, setContacts] = useState<PermissionState>('unknown');

  const refresh = useCallback(() => {
    const read = (get: () => Promise<Reading>, set: (s: PermissionState) => void) =>
      void get().then((p) => set(toState(p))).catch(() => set('ask'));
    read(Camera.getCameraPermissionsAsync, setCamera);
    read(Camera.getMicrophonePermissionsAsync, setMicrophone);
    read(Notifications.getPermissionsAsync, setNotifications);
    read(Contacts.getPermissionsAsync, setContacts);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Camera row counts as on only when the mic is too: a moment needs both.
  const cameraAndMic: PermissionState = camera === 'unknown' || microphone === 'unknown' ? 'unknown'
    : camera === 'granted' && microphone === 'granted' ? 'granted'
      : camera === 'blocked' || microphone === 'blocked' ? 'blocked' : 'ask';

  return { camera: cameraAndMic, microphone, notifications, contacts, refresh };
}
