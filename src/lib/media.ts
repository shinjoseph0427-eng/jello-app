import { Image, type ImageSource } from 'expo-image';
import { clearVideoCacheAsync, type VideoSource } from 'expo-video';

// Media loading rules (the same ones large feed apps use):
// 1. Cache by content, not by URL. Storage paths never change (each upload has a new UUID), but
//    signed URLs rotate, so images use the storage path as their cache key. A re-signed URL still
//    hits the disk cache instead of downloading again.
// 2. Videos stream progressively from the first byte (files are written "fast start") and are
//    kept in expo-video's disk cache, so a clip watched once replays offline and instantly.
// 3. Show the poster first, decode video only for what is on screen (see playback/autoplay.ts).
// 4. Prefetch the next thing the person is most likely to look at, never everything.

export const imageSource = (url: string | undefined, path: string | undefined): ImageSource | undefined =>
  url ? { uri: url, cacheKey: path ? `clip:${path}` : undefined } : undefined;

export const videoSource = (url: string): VideoSource => ({ uri: url, useCaching: true });

const warmed = new Set<string>();
/** Loads images into memory+disk cache ahead of time. Each path is only fetched once per session. */
export function prefetchImages(items: { url?: string; path?: string }[]) {
  for (const { url, path } of items) {
    if (!url || !path || warmed.has(path)) continue;
    warmed.add(path);
    void Image.loadAsync({ uri: url, cacheKey: `clip:${path}` }).catch(() => warmed.delete(path));
  }
}

/** Sign-out / account deletion: remove every cached photo, poster and clip from this device. */
export async function wipeMediaCaches() {
  warmed.clear();
  await Promise.all([
    Image.clearMemoryCache().catch(() => false),
    Image.clearDiskCache().catch(() => false),
    clearVideoCacheAsync().catch(() => undefined),
  ]);
}
