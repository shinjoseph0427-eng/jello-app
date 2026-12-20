import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { wakeNotificationWorker } from '@/features/jello/api';
import { track } from '@/lib/analytics';
import { supabase } from '@/lib/supabase';
import {
  attachGroupClipReply, ClipSharingUnavailableError, contributeTogether, reserveClipUpload, shareClipToGroups,
  startTogether, uploadClipFiles, verifyClip, type ClipPaths,
} from './api';
import type { ClipPoster, PreparedClip } from './media';
import { contributeChain, startThreadWithClip } from '@/features/chains/api';

// Persistent send queue for 3-second clips. A clip is uploaded once and then attached to every
// destination (one Together session with the chosen friends, any number of groups, or a reply).
// Every attach RPC is idempotent for the same uploaded path, so retries never duplicate posts.

const STORAGE_KEY = 'jello.clip-outbox.v1';
const STAGING = 'jello-clip-outbox';
const MAX_QUEUE_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 30 * 60 * 1000;

export type ClipDestinations = {
  groupIds?: string[];
  together?: { friendIds: string[]; kind: 'together' | 'same_moment' };
  contributeTo?: string;
  replyTo?: string;
  chainId?: string;
  /** Camera send to friends: your clip starts a new Thread with them. */
  threadStart?: { friendIds: string[]; title: string };
  chainExportAllowed?: boolean;
  /** 'loop' clips already contain their forward-and-reverse frames. */
  chainCaptureMode?: 'video' | 'loop';
};

type ClipJob = {
  id: string;
  ownerId: string;
  video: { uri: string; bytes: number; durationMs: number; width: number; height: number };
  poster: { uri: string; bytes: number };
  destinations: ClipDestinations;
  paths?: ClipPaths;
  uploaded?: boolean;
  verified?: boolean;
  done: { groups?: boolean; together?: string; contribute?: boolean; reply?: boolean; chain?: boolean; threadStart?: string };
  attempts: number;
  createdAt: number;
  nextAttemptAt?: number;
};

export type ClipOutboxStatus = 'idle' | 'sending' | 'retrying' | 'sent' | 'failed';

const jobs = new Map<string, ClipJob>();
const listeners = new Set<() => void>();
let status: ClipOutboxStatus = 'idle';
let failureMessage: string | null = null;
let deliveryVersion = 0;
let lastTogetherSession: string | null = null;
let activeUserId: string | null = null;
let userVersion = 0;
let hydration: Promise<void> | undefined;
let pendingWrite = Promise.resolve();
let running = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

const emit = () => { for (const listener of listeners) listener(); };
function setStatus(next: ClipOutboxStatus, message: string | null = null) {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = undefined; }
  if (status !== next || failureMessage !== message) { status = next; failureMessage = message; emit(); }
  if (next === 'sent' || next === 'failed') {
    idleTimer = setTimeout(() => setStatus(jobs.size ? 'retrying' : 'idle'), next === 'sent' ? 1800 : 8000);
  }
}

export const getClipOutboxStatus = () => status;
export const getClipOutboxFailure = () => failureMessage;
export const getClipDeliveryVersion = () => deliveryVersion;
export const getLastTogetherSession = () => lastTogetherSession;
// Told when a queued clip lands (ok) or is dropped (not ok), so screens can refresh right away.
const settledListeners = new Set<(destinations: ClipDestinations, ok: boolean) => void>();
export function onClipSettled(listener: (destinations: ClipDestinations, ok: boolean) => void) {
  settledListeners.add(listener);
  return () => { settledListeners.delete(listener); };
}
const settle = (destinations: ClipDestinations, ok: boolean) => { for (const listener of settledListeners) listener(destinations, ok); };

/** Your clip for this Thread is still on its way up. */
export const chainDeliveryPending = (chainId: string) =>
  [...jobs.values()].some((job) => job.destinations.chainId === chainId && !job.done.chain);

/** Resolves once nothing for this Thread is still sending (or after `timeoutMs`). */
export function waitForChainDelivery(chainId: string, timeoutMs = 30_000) {
  if (!chainDeliveryPending(chainId)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(done, timeoutMs);
    const stop = onClipSettled(() => { if (!chainDeliveryPending(chainId)) done(); });
    function done() { clearTimeout(timer); stop(); resolve(); }
  });
}

export function subscribeClipOutbox(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

function hydrate() {
  return hydration ??= (async () => {
    const version = userVersion;
    const stored = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
    if (!stored) return;
    try {
      for (const job of JSON.parse(stored) as ClipJob[]) {
        if (version === userVersion && job.ownerId === activeUserId) jobs.set(job.id, job);
        else removeStaged(job);
      }
    } catch {
      await AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
    }
    if (jobs.size) setStatus('sending');
  })();
}

function persist() {
  const snapshot = JSON.stringify([...jobs.values()]);
  const write = pendingWrite.then(() => AsyncStorage.setItem(STORAGE_KEY, snapshot));
  pendingWrite = write.catch(() => undefined);
  return write;
}

function stage(id: string, clip: PreparedClip, poster: ClipPoster) {
  const directory = new Directory(Paths.document, STAGING);
  directory.create({ intermediates: true, idempotent: true });
  const video = new File(directory, `${id}.mp4`);
  const still = new File(directory, `${id}.jpg`);
  new File(clip.uri).copy(video);
  new File(poster.uri).copy(still);
  return { video: video.uri, poster: still.uri };
}

function removeStaged(job: Pick<ClipJob, 'video' | 'poster'>) {
  for (const uri of [job.video.uri, job.poster.uri]) {
    if (!uri.includes(`/${STAGING}/`)) continue;
    try { const file = new File(uri); if (file.exists) file.delete(); } catch { /* already gone */ }
  }
}

function schedule(milliseconds: number) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { retryTimer = undefined; void drain(); }, milliseconds);
}

const PERMANENT = [
  'Choose 1 to 19 friends', 'You can only add your friends', 'Moment unavailable', 'You already added your clip',
  'This Same Moment has ended', 'Group unavailable', 'Clip unavailable', 'Clips can be up to 3 seconds',
  'Clip format isn’t supported', 'Clip is too large', 'Preview image failed validation', 'Storage limit reached',
  'This clip can’t be shared', 'Rate limit exceeded',
  // Thread: retrying can't fix these, so drop the job and say why instead of spinning forever.
  'It is not your turn', 'Chain unavailable', 'This Chain turn expired', 'You already added to this Chain',
  'Accept the Thread first', 'Too many people for this Thread', 'Choose who to send it to', 'This Chain is full', 'This Thread is full',
];
const isPermanent = (error: unknown) =>
  error instanceof ClipSharingUnavailableError || PERMANENT.some((text) => (error as Error)?.message?.startsWith(text));
const needsFreshUpload = (error: unknown) => {
  const { message, code } = (error ?? {}) as { message?: string; code?: string };
  return code === 'reservation_expired' || message === 'Upload reservation expired'
    || message === 'Upload reservation is invalid' || message === 'Clip has not been verified' || message === 'Clip upload not found';
};

async function deliver(job: ClipJob, assertOwner: () => void) {
  if (!job.paths) {
    job.paths = await reserveClipUpload(job.video.bytes, job.poster.bytes);
    job.uploaded = false;
    job.verified = false;
    await persist().catch(() => undefined);
  }
  assertOwner();
  if (!job.uploaded) {
    await uploadClipFiles(job.paths, job.video.uri, job.poster.uri);
    job.uploaded = true;
  }
  assertOwner();
  if (!job.verified) {
    await verifyClip(job.paths);
    job.verified = true;
  }
  assertOwner();
  const { destinations: target, done, paths } = job;
  if (target.together && !done.together) {
    done.together = await startTogether(paths, target.together.friendIds, target.together.kind);
    lastTogetherSession = done.together;
    track(target.together.kind === 'same_moment' ? 'same_moment_started' : 'together_started');
  }
  if (target.contributeTo && !done.contribute) {
    await contributeTogether(paths, target.contributeTo);
    done.contribute = true;
    track('together_contribution_completed');
  }
  if (target.groupIds?.length && !done.groups) {
    await shareClipToGroups(paths, target.groupIds);
    done.groups = true;
  }
  if (target.replyTo && !done.reply) {
    await attachGroupClipReply(paths, target.replyTo);
    done.reply = true;
    track('clip_reply_sent');
  }
  if (target.chainId && !done.chain) {
    await contributeChain(paths, target.chainId, target.chainExportAllowed !== false, target.chainCaptureMode ?? 'video');
    done.chain = true;
    track('chain_first_contribution_recorded');
    track('contribution_submitted', { mode: target.chainCaptureMode ?? 'video' });
  }
  if (target.threadStart && !done.threadStart) {
    done.threadStart = await startThreadWithClip(paths, target.threadStart.friendIds, target.threadStart.title, target.chainCaptureMode ?? 'video');
    track('chain_created', { prompt: 'camera' });
    track('contribution_submitted', { mode: target.chainCaptureMode ?? 'video' });
  }
  // The push worker sends the caller's own pending notifications, so wake it after attaching.
  wakeNotificationWorker();
  track('clip_shared');
}

async function drain() {
  if (!activeUserId || running) return;
  await hydrate();
  if (running || !activeUserId) return;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = undefined; }
  running = true;
  const version = userVersion;
  let failure: string | null = null;
  let delivered = false;
  try {
    while (version === userVersion) {
      const now = Date.now();
      const all = [...jobs.values()];
      const expired = all.filter((job) => now - job.createdAt >= MAX_QUEUE_AGE_MS);
      const next = all.find((job) => now - job.createdAt < MAX_QUEUE_AGE_MS && (job.nextAttemptAt ?? 0) <= now);
      for (const job of expired) { jobs.delete(job.id); removeStaged(job); failure ??= 'A clip couldn’t be sent'; }
      if (!next) {
        const waiting = [...jobs.values()];
        if (waiting.length) schedule(Math.min(MAX_RETRY_DELAY_MS, Math.max(0, Math.min(...waiting.map((job) => job.nextAttemptAt ?? now)) - now)));
        await persist().catch(() => undefined);
        break;
      }
      const assertOwner = () => { if (next.ownerId !== activeUserId || version !== userVersion) throw new Error('Account changed.'); };
      try {
        await deliver(next, assertOwner);
        jobs.delete(next.id);
        removeStaged(next);
        delivered = true;
        settle(next.destinations, true);
      } catch (error) {
        if (version !== userVersion) break;
        if (isPermanent(error)) {
          jobs.delete(next.id);
          removeStaged(next);
          settle(next.destinations, false);
          failure = error instanceof ClipSharingUnavailableError
            ? 'Video sharing is still in testing. Your clip wasn’t sent.'
            : (error as Error).message || 'A clip couldn’t be sent';
        } else {
          if (needsFreshUpload(error)) { next.paths = undefined; next.uploaded = false; next.verified = false; }
          next.attempts += 1;
          const ceiling = Math.min(MAX_RETRY_DELAY_MS, 1500 * 2 ** Math.min(next.attempts, 12));
          next.nextAttemptAt = Date.now() + Math.round(ceiling * (0.5 + Math.random() * 0.5));
        }
      }
      await persist().catch(() => undefined);
    }
  } finally {
    running = false;
    if (version === userVersion) {
      if (delivered) { deliveryVersion += 1; emit(); }
      if (failure) setStatus('failed', failure);
      else if (retryTimer) setStatus('retrying');
      else if (delivered) setStatus('sent');
    } else if (activeUserId) {
      void drain();
    }
  }
}

/** Queues a prepared clip for every destination. Resolves once it is safely staged on disk. */
export async function enqueueClip(clip: PreparedClip, poster: ClipPoster, destinations: ClipDestinations) {
  // The signed-in user normally arrives from AuthProvider. If this module was reloaded after
  // sign-in (a JS reload or hot update), it lost that; recover it from the live session.
  if (!activeUserId && supabase) {
    const { data } = await supabase.auth.getSession();
    const sessionUser = data.session?.user.id;
    if (sessionUser) setClipOutboxUser(sessionUser);
  }
  const ownerId = activeUserId;
  if (!ownerId) throw new Error('Sign in required.');
  const hasTarget = Boolean(destinations.groupIds?.length || destinations.together?.friendIds.length
    || destinations.contributeTo || destinations.replyTo || destinations.chainId || destinations.threadStart?.friendIds.length);
  if (!hasTarget) throw new Error('Choose who to send it to.');
  await hydrate();
  if (ownerId !== activeUserId) throw new Error('Account changed.');
  const id = Crypto.randomUUID();
  const staged = stage(id, clip, poster);
  const job: ClipJob = {
    id,
    ownerId,
    video: { uri: staged.video, bytes: clip.bytes, durationMs: clip.durationMs, width: clip.width, height: clip.height },
    poster: { uri: staged.poster, bytes: poster.bytes },
    destinations: {
      ...destinations,
      together: destinations.together && { ...destinations.together, friendIds: [...new Set(destinations.together.friendIds)].slice(0, 19) },
    },
    done: {},
    attempts: 0,
    createdAt: Date.now(),
  };
  jobs.set(id, job);
  try {
    await persist();
  } catch (error) {
    jobs.delete(id);
    removeStaged(job);
    throw error;
  }
  setStatus('sending');
  void drain();
  return id;
}

export function resumeClipOutbox() { void drain(); }

export function setClipOutboxUser(userId: string | null) {
  if (activeUserId === userId) return;
  if (activeUserId) void discard();
  activeUserId = userId;
  userVersion += 1;
  hydration = undefined;
  if (userId) void drain();
}

function discard() {
  if (retryTimer) clearTimeout(retryTimer);
  if (idleTimer) clearTimeout(idleTimer);
  retryTimer = undefined;
  idleTimer = undefined;
  for (const job of jobs.values()) removeStaged(job);
  jobs.clear();
  lastTogetherSession = null;
  setStatus('idle');
  return persist().catch(() => undefined);
}

export async function clearClipOutbox() {
  activeUserId = null;
  userVersion += 1;
  await discard();
}

export function clipQueueErrorMessage(error: unknown) {
  if (__DEV__) console.warn('[JelloClipOutbox] Could not queue clip:', error);
  if (error instanceof Error && error.message) return error.message;
  return 'Your clip is still here. Try sending it again.';
}
