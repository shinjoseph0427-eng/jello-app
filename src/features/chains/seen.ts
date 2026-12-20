import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

// "New moment" dots: how many moments you've seen in each Thread. A Thread you've never
// recorded is treated as seen at its current count, so a fresh install or restart never
// lights up every card. Stored on this device only (counts, no media or names).
const KEY = 'jello.thread-seen.v1';
let seen: Record<string, number> = {};
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

void AsyncStorage.getItem(KEY).then((value) => {
  if (value) { try { seen = JSON.parse(value) as Record<string, number>; } catch { seen = {}; } }
  loaded = true;
  emit();
}).catch(() => { loaded = true; emit(); });

let saveTimer: ReturnType<typeof setTimeout> | undefined;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void AsyncStorage.setItem(KEY, JSON.stringify(seen)).catch(() => undefined), 400);
};

export function markThreadSeen(chainId: string, count: number) {
  if (seen[chainId] === count) return;
  seen = { ...seen, [chainId]: count };
  emit();
  save();
}

/** True when moments were added since you last looked. First sight records the baseline. */
export function hasNewMoments(chainId: string, count: number) {
  if (!loaded) return false;
  const last = seen[chainId];
  if (last === undefined) { queueMicrotask(() => markThreadSeen(chainId, count)); return false; }
  return count > last;
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
/** Re-renders when any seen count changes. */
export const useSeenVersion = () => useSyncExternalStore(subscribe, () => seen);
