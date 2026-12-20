import AsyncStorage from '@react-native-async-storage/async-storage';
import type { QueryClient, QueryKey } from '@tanstack/react-query';

// Instant cold start: a small per-account snapshot of the screens people open first (their
// Threads and the albums inside them) is restored before the network answers, then refreshed.
// - Isolation: one storage key per user id; only that user's snapshot is ever restored.
// - Safety: allowlisted query keys only, successful data only, at most MAX_AGE old.
// - Cleanup: dropSnapshot() on sign-out / account deletion removes it from the device.
// Signed media URLs in the snapshot expire on their own; images still load from the disk cache
// because they are cached by storage path (see lib/media.ts), and every query refetches on use.
const VERSION = 1;
const PREFIX = 'jello.query-cache.v1:';
const MAX_AGE = 7 * 24 * 3_600_000;
const MAX_BYTES = 400_000;
const PERSISTED_ROOTS = new Set(['chains', 'chain', 'friends']);

type Snapshot = { version: number; savedAt: number; queries: { key: QueryKey; data: unknown; updatedAt: number }[] };

const storageKey = (userId: string) => `${PREFIX}${userId}`;

export async function restoreSnapshot(client: QueryClient, userId: string) {
  try {
    const raw = await AsyncStorage.getItem(storageKey(userId));
    if (!raw) return;
    const snapshot = JSON.parse(raw) as Snapshot;
    if (snapshot.version !== VERSION || Date.now() - snapshot.savedAt > MAX_AGE) {
      await AsyncStorage.removeItem(storageKey(userId));
      return;
    }
    for (const query of snapshot.queries) {
      // Never overwrite fresher data that already arrived from the network.
      if ((client.getQueryState(query.key)?.dataUpdatedAt ?? 0) >= query.updatedAt) continue;
      client.setQueryData(query.key, query.data, { updatedAt: query.updatedAt });
    }
  } catch {
    await AsyncStorage.removeItem(storageKey(userId)).catch(() => undefined);
  }
}

/** Saves allowlisted queries for this user (debounced). Returns an unsubscribe function. */
export function persistSnapshots(client: QueryClient, userId: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const save = () => {
    timer = undefined;
    if (stopped) return;
    const queries = client.getQueryCache().getAll()
      .filter((query) => PERSISTED_ROOTS.has(String(query.queryKey[0])) && query.state.status === 'success' && query.state.data != null)
      .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
      .map((query) => ({ key: query.queryKey, data: query.state.data, updatedAt: query.state.dataUpdatedAt }));
    // Keep the newest entries within the size budget.
    const kept: Snapshot['queries'] = [];
    let size = 0;
    for (const query of queries) {
      const bytes = JSON.stringify(query).length;
      if (size + bytes > MAX_BYTES) break;
      kept.push(query);
      size += bytes;
    }
    const snapshot: Snapshot = { version: VERSION, savedAt: Date.now(), queries: kept };
    void AsyncStorage.setItem(storageKey(userId), JSON.stringify(snapshot)).catch(() => undefined);
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || !PERSISTED_ROOTS.has(String(event.query.queryKey[0]))) return;
    if (!timer) timer = setTimeout(save, 1_500);
  });
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    unsubscribe();
  };
}

export async function dropSnapshot(userId: string) {
  await AsyncStorage.removeItem(storageKey(userId)).catch(() => undefined);
}
