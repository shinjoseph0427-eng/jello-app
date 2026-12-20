import { requireOptionalNativeModule } from 'expo';

// On-device clip processing (modules/jello-media, AVFoundation). Present from the build that
// introduced 3-second clips; older dev builds get a clear "update" message instead of a crash.

export const CLIP_MAX_MS = 3000;
/** Loop source length: played forward then reversed, it stays within CLIP_MAX_MS. */
export const LOOP_SOURCE_MS = 1500;

export type PreparedClip = { uri: string; durationMs: number; width: number; height: number; bytes: number };
export type ClipPoster = { uri: string; width: number; height: number; bytes: number };
export type RewindClip = { uri: string; caption?: string };
export type RewindOptions = { title?: string; subtitle?: string; closing?: string; muted?: boolean };

type JelloMediaModule = {
  isAvailable(): boolean;
  trimClip(uri: string, maxDurationMs: number, muted: boolean): Promise<PreparedClip>;
  posterFrame(uri: string): Promise<ClipPoster>;
  makeLoop?(uri: string, sourceMs: number): Promise<PreparedClip>;
  composeRewind(clips: RewindClip[], options: RewindOptions): Promise<{ uri: string; durationMs: number }>;
  // Added with Living Collage; older builds don't have them.
  composeCollage?(clips: CollageClipFrame[], options: CollageOptions): Promise<{ uri: string; durationMs: number }>;
  sceneBrightness?(front: boolean): number | null;
};
export type CollageClipFrame = { uri: string; x: number; y: number; width: number; height: number };
export type CollageOptions = { title?: string; subtitle?: string; durationMs?: number };

const native = requireOptionalNativeModule<JelloMediaModule>('JelloMedia');

export const clipMediaAvailable = () => Boolean(native?.isAvailable());

export class ClipMediaUnavailableError extends Error {
  constructor() {
    super('Update jello to record and share 3-second clips.');
  }
}

function module() {
  if (!native) throw new ClipMediaUnavailableError();
  return native;
}

/** Normalises a recorded or imported video to an MP4 of at most 3 s, keeping its orientation. */
export const prepareClip = (uri: string, muted = false) => module().trimClip(uri, CLIP_MAX_MS, muted);
export const clipPoster = (uri: string) => module().posterFrame(uri);
export const composeRewind = (clips: RewindClip[], options: RewindOptions) => module().composeRewind(clips, options);

export const loopAvailable = () => typeof native?.makeLoop === 'function';
/** Builds a silent forward-then-reverse clip on device. The file holds the real reversed frames. */
export function makeLoop(uri: string) {
  const media = module();
  if (!media.makeLoop) throw new ClipMediaUnavailableError();
  return media.makeLoop(uri, LOOP_SOURCE_MS);
}

export const collageExportAvailable = () => typeof native?.composeCollage === 'function';
/** Renders the collage as one 3-second 1080×1920 video, every moment moving at once (silent). */
export function composeCollage(clips: CollageClipFrame[], options: CollageOptions) {
  const media = module();
  if (!media.composeCollage) throw new ClipMediaUnavailableError();
  return media.composeCollage(clips, options);
}

export const sceneBrightnessAvailable = () => typeof native?.sceneBrightness === 'function';
/** EV100 the running camera is exposing for; lower is darker (~<5 is a dim room). Null if unknown. */
export function sceneBrightness(front: boolean) {
  try { return native?.sceneBrightness?.(front) ?? null; } catch { return null; }
}
