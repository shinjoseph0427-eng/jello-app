import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

// Album tiles play muted, only while visible, at most MAX_AUTOPLAY at once (tune after profiling
// real devices). They stop when the screen loses focus or the app leaves the foreground, and
// never autoplay when the person turned it off or asked the system to reduce motion.
export const MAX_AUTOPLAY = 2;
const KEY = 'jello.autoplay.v1';

let enabled = true;
const listeners = new Set<() => void>();
void AsyncStorage.getItem(KEY).then((value) => {
  if (value === '0') {
    enabled = false;
    listeners.forEach((listener) => listener());
  }
}).catch(() => undefined);

export function setAutoplayEnabled(value: boolean) {
  enabled = value;
  listeners.forEach((listener) => listener());
  void AsyncStorage.setItem(KEY, value ? '1' : '0').catch(() => undefined);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const useAutoplaySetting = () => useSyncExternalStore(subscribe, () => enabled);

/** True while this screen may autoplay video at all. */
export function useAutoplayAllowed() {
  const setting = useAutoplaySetting();
  const reduceMotion = useReducedMotion();
  const [focused, setFocused] = useState(true);
  const [active, setActive] = useState(AppState.currentState === 'active');
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  return setting && !reduceMotion && focused && active;
}
