import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import { preparePhoto, sendFirstSide, sendReply, type MomentLayout, type PhotoRef, type PreparedPhoto } from './api';
import { confirmModerationConsent, moderationConsentRequired } from './moderationConsent';

const STORAGE_KEY = 'jello.photo-outbox.v1';
const STAGING_DIRECTORY = `${FileSystem.documentDirectory}jello-photo-outbox/`;
const MAX_QUEUE_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 30 * 60 * 1000;
const CONCURRENT_SENDS = 2;
const jobs = new Map<string, OutboxJob>();
const prepared = new Map<string, Promise<PreparedPhoto>>();
const stagingJobs = new Set<string>();
let hydration: Promise<void> | undefined;
let pendingWrite = Promise.resolve();
let running = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let status: PhotoOutboxStatus = 'idle';
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let deliveryVersion = 0;
const listeners = new Set<() => void>();

export type PhotoOutboxStatus = 'idle' | 'sending' | 'retrying' | 'sent' | 'failed';

function setStatus(next: PhotoOutboxStatus) {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = undefined; }
  if (status !== next) { status = next; for (const listener of listeners) listener(); }
  if (next === 'sent' || next === 'failed') {
    idleTimer = setTimeout(() => setStatus(jobs.size ? 'retrying' : 'idle'), next === 'sent' ? 1800 : 8000);
  }
}

export const getPhotoOutboxStatus = () => status;
export const getPhotoDeliveryVersion = () => deliveryVersion;
export function subscribePhotoOutbox(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); }

type OutboxJob = {
  id: string;
  ownerId: string;
  kind: 'first' | 'reply';
  photo: PhotoRef;
  friendId?: string;
  momentId?: string;
  layout?: MomentLayout;
  requestKey: string;
  attempts: number;
  createdAt: number;
  nextAttemptAt?: number;
};

let activeUserId: string | null = null;
let userVersion = 0;

function hydrate() {
  return hydration ??= (async () => {
    const version = userVersion;
    const stored = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
    if (stored) {
      try {
        for (const job of JSON.parse(stored) as OutboxJob[]) {
          const stagedName = job.photo.uri.match(/\/jello-photo-outbox\/([0-9a-f-]{36}\.jpg)$/i)?.[1];
          if (stagedName) job.photo.uri = `${STAGING_DIRECTORY}${stagedName}`;
          if (version === userVersion && job.ownerId && job.ownerId === activeUserId) jobs.set(job.id, job);
          else removeStagedPhoto(job.photo.uri);
        }
      } catch {
        await AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
      }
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

async function stagePhoto(jobId: string, photo: PhotoRef, preparation?: Promise<PreparedPhoto>): Promise<PreparedPhoto> {
  // Save the already-normalized JPEG, which is independent of the camera/picker's temporary URI.
  const normalized = await (preparation ?? preparePhoto(photo));
  const directory = new Directory(Paths.document, 'jello-photo-outbox');
  directory.create({ intermediates: true, idempotent: true });
  const destination = new File(directory, `${jobId}.jpg`);
  try {
    destination.create();
    destination.write(new Uint8Array(normalized.bytes));
  } catch (error) {
    if (destination.exists) removeStagedPhoto(destination.uri);
    throw error;
  }
  return { ...normalized, uri: destination.uri };
}

export function photoQueueErrorMessage(error: unknown) {
  if (__DEV__) console.warn('[JelloPhotoOutbox] Could not queue photo:', error);
  if (error instanceof Error) {
    if (error.message === moderationConsentRequired) return error.message;
    if (error.message === 'Sign in required.' || error.message === 'Account changed.') {
      return 'Sign in again before sending this photo.';
    }
  }
  return 'Your photo is still here. Try sending it again. If it still won’t send, retake it or choose another photo.';
}

function removeStagedPhoto(uri: string) {
  if ([...jobs.values()].some((job) => job.photo.uri === uri)) return;
  const fileName = uri.slice(STAGING_DIRECTORY.length);
  if (uri.startsWith(STAGING_DIRECTORY) && /^[0-9a-f-]{36}\.jpg$/i.test(fileName))
    void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

function schedule(milliseconds: number) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { retryTimer = undefined; void drain(); }, milliseconds);
}

function isPermanentFailure(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (code === 'content_rejected' || code === 'consent_required') return true;
  return code === 'P0001' && [
    'Recipient is unavailable',
    'You can only send moments to available friends',
    'Moment is unavailable',
    'Moment expired',
    'Photo cannot be uploaded in this state',
    'Photo cannot be attached in this state',
    'File type or size is not allowed',
    'Invalid photo metadata',
    'Moment request does not match the original send',
    'Storage limit reached',
  ].includes(message ?? '');
}

async function deliver(job: OutboxJob, version: number, preparation: Promise<PreparedPhoto>) {
  const assertOwner = () => {
    if (job.ownerId !== activeUserId || version !== userVersion) throw new Error('Account changed.');
  };
  assertOwner();
  if (job.kind === 'first' && job.friendId && job.layout) {
    await sendFirstSide(job.friendId, job.photo, job.layout, preparation, job.requestKey, assertOwner);
  } else if (job.kind === 'reply' && job.momentId) {
    await sendReply(job.momentId, job.photo, preparation, assertOwner);
  }
  assertOwner();
}

async function drain() {
  if (!activeUserId || running) return;
  await hydrate();
  if (running || !activeUserId) return;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = undefined; }
  running = true;
  const version = userVersion;
  let failed = false;
  let delivered = false;
  try {
    while (version === userVersion) {
      const now = Date.now();
      const available = [...jobs.values()].filter((job) => !stagingJobs.has(job.id));
      const expired = available.filter((job) => now - job.createdAt >= MAX_QUEUE_AGE_MS);
      const batch = available.filter((job) =>
        now - job.createdAt < MAX_QUEUE_AGE_MS && (job.nextAttemptAt ?? 0) <= now,
      ).slice(0, CONCURRENT_SENDS);
      if (!batch.length && !expired.length) {
        if (available.length) {
          const nextAt = Math.min(...available.map((job) =>
            Math.min(job.nextAttemptAt ?? now, job.createdAt + MAX_QUEUE_AGE_MS)));
          schedule(Math.min(MAX_RETRY_DELAY_MS, Math.max(0, nextAt - now)));
        }
        break;
      }
      const removed = [...expired];
      if (expired.length) failed = true;
      const preparations = new Map<string, Promise<PreparedPhoto>>();
      const results = await Promise.allSettled(batch.map((job) => {
        const preparation = prepared.get(job.id) ?? preparations.get(job.photo.uri) ?? preparePhoto(job.photo);
        void preparation.catch(() => undefined);
        preparations.set(job.photo.uri, preparation);
        return deliver(job, version, preparation);
      }));
      if (version !== userVersion) break;

      batch.forEach((job, index) => {
        const result = results[index];
        if (!result) return;
        prepared.delete(job.id);
        if (result.status === 'fulfilled') {
          delivered = true;
          removed.push(job);
        } else if (isPermanentFailure(result.reason)) {
          failed = true;
          removed.push(job);
        } else {
          job.attempts += 1;
          const ceiling = Math.min(MAX_RETRY_DELAY_MS, 1500 * 2 ** Math.min(job.attempts, 12));
          job.nextAttemptAt = Date.now() + Math.round(ceiling * (0.5 + Math.random() * 0.5));
        }
      });
      for (const job of removed) { jobs.delete(job.id); prepared.delete(job.id); }
      const saved = await persist().then(() => true, () => false);
      if (saved) for (const job of removed) removeStagedPhoto(job.photo.uri);
    }
  } finally {
    running = false;
    if (version === userVersion) {
      if (delivered) {
        deliveryVersion += 1;
        for (const listener of listeners) listener();
      }
      if (failed) setStatus('failed');
      else if (retryTimer) setStatus('retrying');
      else if (delivered) setStatus('sent');
    } else if (activeUserId) {
      void drain();
    }
  }
}

async function enqueue(batch: OutboxJob[], preparation?: Promise<PreparedPhoto>) {
  const [first] = batch;
  if (!first) return false;
  const version = userVersion;
  if (preparation) void preparation.catch(() => undefined);
  setStatus('sending');
  try {
    await hydrate();
    if (version !== userVersion) return false;
    const stagedPhoto = await stagePhoto(first.id, first.photo, preparation);
    if (version !== userVersion) {
      removeStagedPhoto(stagedPhoto.uri);
      return false;
    }
    for (const job of batch) {
      stagingJobs.add(job.id);
      const { uri, width, height } = stagedPhoto;
      jobs.set(job.id, { ...job, photo: { uri, width, height } });
      prepared.set(job.id, Promise.resolve(stagedPhoto));
    }
    try { await persist(); }
    finally { for (const job of batch) stagingJobs.delete(job.id); }
    if (version !== userVersion) return false;
    void drain();
    return true;
  } catch (error) {
    if (version !== userVersion) return false;
    const photos = new Set<string>();
    for (const job of batch) {
      const staged = jobs.get(job.id);
      jobs.delete(job.id);
      prepared.delete(job.id);
      if (staged) photos.add(staged.photo.uri);
    }
    setStatus(jobs.size ? 'retrying' : 'idle');
    if (photos.size && await persist().then(() => true, () => false)) {
      for (const uri of photos) removeStagedPhoto(uri);
    }
    throw error;
  }
}

export async function enqueueFirstSides(friendIds: string[], photo: PhotoRef, layout: MomentLayout, preparation?: Promise<PreparedPhoto>) {
  const ownerId = activeUserId;
  if (!ownerId) throw new Error('Sign in required.');
  await confirmModerationConsent(ownerId);
  if (ownerId !== activeUserId) throw new Error('Account changed.');
  const { uri, width, height } = photo;
  const recipients = [...new Set(friendIds)].filter(Boolean).slice(0, 20);
  const batch = recipients.map((friendId): OutboxJob => {
    const id = Crypto.randomUUID();
    return { id, ownerId, kind: 'first', friendId, photo: { uri, width, height }, layout, requestKey: id, attempts: 0, createdAt: Date.now() };
  });
  return enqueue(batch, preparation);
}

export async function enqueueReply(momentId: string, photo: PhotoRef, preparation?: Promise<PreparedPhoto>) {
  const ownerId = activeUserId;
  if (!ownerId) throw new Error('Sign in required.');
  await confirmModerationConsent(ownerId);
  if (ownerId !== activeUserId) throw new Error('Account changed.');
  const id = Crypto.randomUUID();
  const { uri, width, height } = photo;
  return enqueue([{ id, ownerId, kind: 'reply', momentId, photo: { uri, width, height }, requestKey: id, attempts: 0, createdAt: Date.now() }], preparation);
}

export function resumePhotoOutbox() { void drain(); }

export function setPhotoOutboxUser(userId: string | null) {
  if (activeUserId === userId) return;
  if (activeUserId) discardJobs();
  activeUserId = userId;
  userVersion += 1;
  if (userId) void drain();
}

function discardJobs() {
  if (retryTimer) clearTimeout(retryTimer);
  if (idleTimer) clearTimeout(idleTimer);
  retryTimer = undefined;
  idleTimer = undefined;
  const photos = new Set([...jobs.values()].map((job) => job.photo.uri));
  jobs.clear();
  for (const uri of photos) removeStagedPhoto(uri);
  prepared.clear();
  stagingJobs.clear();
  setStatus('idle');
  return persist().catch(() => undefined);
}

export async function clearPhotoOutbox() {
  activeUserId = null;
  userVersion += 1;
  await discardJobs();
}
