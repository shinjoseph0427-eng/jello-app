import type { CameraCapturedPicture } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { isInsetMoment, momentInsetScale } from '@/theme/widgetFrame';
import { supabase } from '@/lib/supabase';
import { Image } from 'expo-image';
import { confirmModerationConsent, moderationConsentRequired, moderationEnabled } from './moderationConsent';

export type Friend = {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  username_completed?: boolean;
};
export type IncomingRequest = Friend & {
  request_id: string;
  sender_id: string;
  created_at: string;
};
export type BlockedUser = Friend & { blocked_at: string };
export type FriendInvite = Friend & { sender_id: string; expires_at: string };
export type DirectMessage = {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string | null;
  created_at: string;
  kind: 'text' | 'image' | 'audio';
  media_path: string | null;
  media_url?: string;
  duration_ms: number | null;
};
export type Moment = {
  id: string;
  status:
    | 'pending_upload'
    | 'waiting_for_friend'
    | 'reply_uploading'
    | 'completed'
    | 'expired'
    | 'cancelled'
    | 'failed';
  initiator_id: string;
  responder_id: string;
  other_display_name: string;
  other_avatar_path: string | null;
  other_avatar_url?: string;
  side_one_path: string | null;
  side_two_path: string | null;
  side_one_url?: string;
  side_two_url?: string;
  created_at: string;
  completed_at: string | null;
  expires_at: string;
  layout: MomentLayout;
};
export type MomentLayout = 'full' | 'left' | 'right' | 'top' | 'bottom' | 'circle' | 'rounded';
export type PreparedPhoto = {
  uri: string;
  width: number;
  height: number;
  bytes: ArrayBuffer;
  byteLength: number;
};
export type AppNotification = {
  id: string;
  event_type:
    | 'friend_request'
    | 'friend_accepted'
    | 'moment_received'
    | 'moment_completed'
    | 'reaction'
    | 'public_approval_requested'
    | 'moment_published'
    | 'nudge'
    | 'group_added'
    | 'together_invite'
    | 'together_contribution'
    | 'same_moment'
    | 'clip_reply'
    | 'rewind_ready'
    | 'chain_invite'
    | 'chain_turn'
    | 'chain_accepted'
    | 'chain_completed'
    | 'chain_grew';
  entity_id: string | null;
  title: string;
  body: string;
  data: { url?: string; momentId?: string } | null;
  actor_id: string | null;
  actor_name: string | null;
  actor_avatar_path: string | null;
  read_at: string | null;
  created_at: string;
};

const MAX_PHOTO_EDGE = 1536;
const JPEG_QUALITY = 0.72;
const SIGNED_URL_TTL_SECONDS = 3600;
const SIGNED_URL_REUSE_MS = 50 * 60 * 1000;
const SIGNED_URL_CACHE_LIMIT = 600;
const signedPhotoUrls = new Map<string, { url: string; expiresAt: number }>();
let photoAccessVersion = 0;

function client() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

function kickNotificationWorker() {
  void client()
    .functions.invoke('send-notifications')
    .catch(() => undefined);
}
export function wakeNotificationWorker() {
  kickNotificationWorker();
}

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const withTimeout = async <T>(operation: PromiseLike<T>, milliseconds = 12_000): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(operation),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Network request timed out.')), milliseconds);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};
async function withRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) await delay(250 * 2 ** attempt + Math.random() * 180);
    }
  }
  throw lastError;
}

export type PhotoRef = Pick<CameraCapturedPicture, 'uri' | 'width' | 'height'>;

export async function preparePhoto(photo: PhotoRef, cropRatio?: number, widgetLayout?: MomentLayout): Promise<PreparedPhoto> {
  const context = ImageManipulator.manipulate(photo.uri);
  let sourceWidth = photo.width;
  let sourceHeight = photo.height;
  if (cropRatio && sourceWidth > 0 && sourceHeight > 0) {
    if (widgetLayout && isInsetMoment(widgetLayout)) {
      const size = Math.max(1, Math.floor(Math.min(sourceWidth, sourceHeight) * momentInsetScale));
      context.crop({ originX: Math.floor((sourceWidth - size) / 2), originY: Math.floor((sourceHeight - size) / 2), width: size, height: size });
      sourceWidth = size;
      sourceHeight = size;
    } else {
    const squareSize = widgetLayout ? Math.min(sourceWidth, sourceHeight) : undefined;
    const cropWidth = Math.max(1, squareSize
      ? Math.floor(squareSize * Math.min(1, cropRatio))
      : Math.min(sourceWidth, Math.round(sourceHeight * cropRatio)));
    const cropHeight = Math.max(1, squareSize
      ? Math.floor(squareSize / Math.max(1, cropRatio))
      : Math.min(sourceHeight, Math.round(sourceWidth / cropRatio)));
    context.crop({
      originX: squareSize ? Math.floor((sourceWidth - squareSize) / 2) + (widgetLayout === 'right' ? squareSize - cropWidth : 0) : Math.floor((sourceWidth - cropWidth) / 2),
      originY: squareSize ? Math.floor((sourceHeight - squareSize) / 2) + (widgetLayout === 'bottom' ? squareSize - cropHeight : 0) : Math.floor((sourceHeight - cropHeight) / 2),
      width: cropWidth,
      height: cropHeight,
    });
    sourceWidth = cropWidth;
    sourceHeight = cropHeight;
    }
  }
  const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  if (scale < 1) context.resize({ width, height });
  const rendered = await context.renderAsync();
  const result = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
  const bytes = await readCapturedPhoto(result.uri);
  return {
    uri: result.uri,
    width: result.width,
    height: result.height,
    bytes,
    byteLength: bytes.byteLength,
  };
}

async function readCapturedPhoto(uri: string) {
  if (uri.startsWith('file://')) return new File(uri).arrayBuffer();
  const response = await fetch(uri);
  if (!response.ok) throw new Error('Could not prepare the captured photo.');
  return response.arrayBuffer();
}

export async function listFriends() {
  const { data, error } = await client().rpc('list_friends');
  if (error) throw error;
  return (data ?? []) as Friend[];
}

export async function listDirectMessages(targetId: string, beforeTime?: string) {
  const { data, error } = await client().rpc('list_direct_messages', {
    target_id: targetId,
    before_time: beforeTime ?? null,
    result_limit: 100,
  });
  if (error) throw error;
  const messages = (data ?? []) as DirectMessage[];
  const paths = messages.flatMap((x) => (x.media_path ? [x.media_path] : []));
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await client()
      .storage.from('chat-media')
      .createSignedUrls(paths, 3600);
    signed?.forEach((x, i) => {
      const path = paths[i];
      if (path && x.signedUrl) urls.set(path, x.signedUrl);
    });
  }
  return messages.map((x) => ({
    ...x,
    media_url: x.media_path ? urls.get(x.media_path) : undefined,
  }));
}

export async function sendDirectMessage(targetId: string, body: string) {
  const text = body.trim();
  await confirmModerationConsent();
  await verifyContentSafety({ text });
  const { data, error } = await client().rpc('send_direct_message', {
    target_id: targetId,
    message_body: text,
  });
  if (error) throw error;
  return data as string;
}

async function verifyContentSafety(content: { text: string } | { path: string }) {
  if (!moderationEnabled) return;
  const { data, error } = await withTimeout(
    client().functions.invoke('moderate-content', { body: content }),
    45_000,
  );
  if (error) {
    const response = (error as { context?: Response }).context;
    if (response?.status === 403 && (await response.json().catch(() => null))?.code === 'consent_required') {
      throw Object.assign(new Error(moderationConsentRequired), { code: 'consent_required' });
    }
    if (response?.status === 422) {
      throw Object.assign(new Error('This content could not be sent under Jello’s safety rules.'), {
        code: 'content_rejected',
      });
    }
    throw new Error('Safety check unavailable. Try again.');
  }
  if (data?.approved !== true) throw new Error('Safety approval was not confirmed.');
}

export async function deleteDirectMessageForMe(messageId: string) {
  const { error } = await client().rpc('delete_direct_message_for_me', {
    target_message_id: messageId,
  });
  if (error) throw error;
}

export async function unsendDirectMessage(messageId: string) {
  const { error } = await client().rpc('unsend_direct_message', {
    target_message_id: messageId,
  });
  if (error) throw error;
}

export async function sendDirectMedia(
  targetId: string,
  kind: 'image' | 'audio',
  uri: string,
  durationMs?: number,
) {
  const user = (await client().auth.getUser()).data.user;
  if (!user) throw new Error('Sign in required.');
  await confirmModerationConsent(user.id);
  let uploadUri = uri;
  if (kind === 'image') {
    const rendered = await ImageManipulator.manipulate(uri).renderAsync();
    const normalized = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.82 });
    uploadUri = normalized.uri;
  }
  const response = await fetch(uploadUri);
  if (!response.ok) throw new Error(`Could not prepare ${kind}.`);
  const bytes = await response.arrayBuffer();
  const contentType = kind === 'image' ? 'image/jpeg' : 'audio/mp4';
  const { data: path, error: reservationError } = await client().rpc('reserve_media_upload', {
    target_id: targetId,
    message_kind: kind,
    byte_size: bytes.byteLength,
    mime_type: contentType,
  });
  if (reservationError || !path) throw reservationError ?? new Error('Could not reserve upload.');
  const { error: uploadError } = await client()
    .storage.from('chat-media')
    .upload(path as string, bytes, { contentType });
  if (uploadError) throw uploadError;
  await verifyContentSafety({ path: path as string });
  const { error } = await client().rpc('send_direct_media', {
    target_id: targetId,
    message_kind: kind,
    path,
    duration: durationMs ?? null,
  });
  if (error) {
    await client().storage.from('chat-media').remove([path]);
    throw error;
  }
}

export async function getAvatarUrl(path: string | null) {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  const { data, error } = await client()
    .storage.from('avatars')
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (error) throw error;
  return data.signedUrl;
}

export async function uploadAvatar(uri: string) {
  const user = (await client().auth.getUser()).data.user;
  if (!user) throw new Error('Sign in required.');
  await confirmModerationConsent(user.id);
  const rendered = await ImageManipulator.manipulate(uri)
    .resize({ width: 1024, height: 1024 })
    .renderAsync();
  const normalized = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.82 });
  const response = await fetch(normalized.uri);
  if (!response.ok) throw new Error('Could not prepare profile photo.');
  const bytes = await response.arrayBuffer();
  const { data: path, error: reservationError } = await client().rpc('reserve_media_upload', {
    target_id: null,
    message_kind: 'avatar',
    byte_size: bytes.byteLength,
    mime_type: 'image/jpeg',
  });
  if (reservationError || !path)
    throw reservationError ?? new Error('Could not reserve profile upload.');
  const { error } = await client()
    .storage.from('avatars')
    .upload(path as string, bytes, { contentType: 'image/jpeg', cacheControl: '3600' });
  if (error) throw error;
  await verifyContentSafety({ path: path as string });
  const { error: profileError } = await client().rpc('set_avatar', { path });
  if (profileError) throw profileError;
  return path as string;
}

export async function getMyProfile() {
  const { data, error } = await client()
    .from('profiles')
    .select('id, username, display_name, avatar_path, username_completed')
    .single();
  if (error) throw error;
  return data as Friend;
}

export async function setProfileIdentity(username: string, displayName: string) {
  const { data, error } = await client().rpc('set_profile_identity', {
    requested_username: username,
    requested_display_name: displayName,
  });
  if (error) throw error;
  return (data?.[0] ?? null) as Friend | null;
}

export async function searchPeople(query: string) {
  const { data, error } = await client().rpc('search_profiles', { query, result_limit: 20 });
  if (error) throw error;
  return (data ?? []) as Friend[];
}

export async function listIncomingRequests(): Promise<IncomingRequest[]> {
  const { data, error } = await client().rpc('list_incoming_friend_requests');
  if (error) throw error;
  const requests = (data ?? []) as Omit<IncomingRequest, 'id'>[];
  return requests.map((request) => ({ ...request, id: request.sender_id }));
}

export async function sendFriendRequest(targetId: string) {
  const { error } = await client().rpc('send_friend_request', { target_id: targetId });
  if (error) throw error;
  kickNotificationWorker();
}

export async function respondFriendRequest(requestId: string, accept: boolean) {
  const { error } = await client().rpc('respond_friend_request', { request_id: requestId, accept });
  if (error) throw error;
  if (accept) kickNotificationWorker();
}

export async function removeFriend(targetId: string) {
  const { error } = await client().rpc('remove_friend', { target_id: targetId });
  if (error) throw error;
}

export async function blockUser(targetId: string) {
  const { error } = await client().rpc('block_user', { target_id: targetId });
  if (error) throw error;
}

export async function unblockUser(targetId: string) {
  const { error } = await client().rpc('unblock_user', { target_id: targetId });
  if (error) throw error;
}

export async function listBlockedUsers() {
  const { data, error } = await client().rpc('list_blocked_users');
  if (error) throw error;
  return (data ?? []) as BlockedUser[];
}

export class NudgeCooldownError extends Error {
  constructor(public availableAt: string | null) {
    super('You already nudged them recently.');
  }
}

/** Sends one gentle reminder to a friend. Returns when the next nudge to them is allowed. */
export async function sendNudge(targetId: string) {
  const { data, error } = await client().rpc('send_nudge', { target_id: targetId });
  if (error) {
    if (error.message.includes('Nudge cooldown')) throw new NudgeCooldownError(error.details ?? null);
    if (error.message.includes('Nudge limit')) throw new Error('That’s a lot of nudges for today. Try again tomorrow.');
    throw error;
  }
  kickNotificationWorker();
  return data as string;
}

export async function listNudgeCooldowns() {
  const { data, error } = await client().rpc('list_nudge_cooldowns');
  if (error) throw error;
  return new Map(((data ?? []) as { recipient_id: string; available_at: string }[])
    .map((row) => [row.recipient_id, Date.parse(row.available_at)]));
}

export async function createFriendInvite() {
  const { data, error } = await client().rpc('create_friend_invite');
  if (error) throw error;
  return data as string;
}

export async function getFriendInvite(token: string) {
  const { data, error } = await client().rpc('get_friend_invite', { raw_token: token });
  if (error) throw error;
  return (data?.[0] ?? null) as FriendInvite | null;
}

export async function acceptFriendInvite(token: string) {
  const { data, error } = await client().rpc('accept_friend_invite', { raw_token: token });
  if (error) throw error;
  kickNotificationWorker();
  return data as string;
}

export type InviteSender = { sender_id: string; username: string; display_name: string; avatar_path: string | null };

/** Your reusable personal invite code (jellotwosides.com/i/<code>). */
export async function getMyInviteCode() {
  const { data, error } = await client().rpc('get_my_invite_code');
  if (error) throw error;
  return data as string;
}

export async function getInviteCode(code: string) {
  const { data, error } = await client().rpc('get_invite_code', { invite_code: code });
  if (error) throw error;
  return ((data as InviteSender[] | null)?.[0] ?? null);
}

/** Returns the inviter's id, or null when the code is unavailable. */
export async function acceptInviteCode(code: string) {
  const { data, error } = await client().rpc('accept_invite_code', { invite_code: code });
  if (error) throw error;
  if (data) kickNotificationWorker();
  return (data as string | null) ?? null;
}

export async function deleteMomentFromAlbum(momentId: string) {
  const { error } = await withTimeout(client().rpc('delete_moment_from_album', {
    target_moment_id: momentId,
  }), 8_000);
  if (error) throw error;
}

export async function reportMoment(
  momentId: string,
  reason: 'nudity' | 'harassment' | 'violence' | 'impersonation' | 'spam' | 'other',
  details?: string,
) {
  const { error } = await client().rpc('report_moment', {
    target_moment_id: momentId,
    report_reason: reason,
    report_details: details ?? null,
  });
  if (error) throw error;
}

export async function reportDirectMessage(messageId: string, reason: 'harassment' | 'spam' | 'other') {
  const { error } = await client().rpc('report_direct_message', {
    target_message_id: messageId,
    report_reason: reason,
  });
  if (error) throw error;
}

async function signedUrlsFor(paths: string[], bucket: 'jello-photos' | 'avatars' | 'jello-clips', timeout: number) {
  const version = photoAccessVersion;
  const now = Date.now();
  const urls = new Map<string, string>();
  const missing: string[] = [];
  for (const path of paths) {
    const cached = signedPhotoUrls.get(`${bucket}:${path}`);
    if (cached && cached.expiresAt > now) urls.set(path, cached.url);
    else missing.push(path);
  }
  if (missing.length) {
    const { data, error } = await withTimeout(
      client().storage.from(bucket).createSignedUrls(missing, SIGNED_URL_TTL_SECONDS),
      timeout,
    );
    if (version !== photoAccessVersion) return new Map<string, string>();
    if (error) throw error;
    data.forEach((item, index) => {
      const path = missing[index];
      if (!path || !item.signedUrl) return;
      const key = `${bucket}:${path}`;
      signedPhotoUrls.delete(key);
      signedPhotoUrls.set(key, { url: item.signedUrl, expiresAt: now + SIGNED_URL_REUSE_MS });
      urls.set(path, item.signedUrl);
    });
    for (const key of signedPhotoUrls.keys()) {
      if (signedPhotoUrls.size <= SIGNED_URL_CACHE_LIMIT) break;
      signedPhotoUrls.delete(key);
    }
  }
  return urls;
}

function prefetchMomentImages(moments: Moment[]) {
  for (const { side_one_url, side_one_path } of moments.slice(0, 3)) {
    if (side_one_url && side_one_path) {
      void Image.loadAsync({ uri: side_one_url, cacheKey: `jello-photo:${side_one_path}` })
        .catch(() => undefined);
    }
  }
}

export async function listNotifications(beforeTime?: string) {
  const { data, error } = await client().rpc('list_notifications', {
    result_limit: 40,
    before_time: beforeTime ?? null,
  });
  if (error) throw error;
  return (data ?? []) as AppNotification[];
}

export async function notificationUnreadCount() {
  const { data, error } = await client().rpc('notification_unread_count');
  if (error) throw error;
  return Number(data ?? 0);
}

export async function markNotificationRead(notificationId: string) {
  const { error } = await client().rpc('mark_notification_read', {
    target_notification_id: notificationId,
  });
  if (error) throw error;
}

/** Marks every inbox item about one Thread (or other entity) read; returns how many changed. */
export async function markEntityNotificationsRead(entityId: string) {
  const { data, error } = await client().rpc('mark_entity_notifications_read', { target_entity: entityId });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function markAllNotificationsRead() {
  const { error } = await client().rpc('mark_all_notifications_read');
  if (error) throw error;
}

export async function dismissNotification(notificationId: string) {
  const { error } = await client().rpc('dismiss_notification', {
    target_notification_id: notificationId,
  });
  if (error) throw error;
}

export async function registerPushToken(
  token: string,
  deviceId: string,
  platform: 'ios' | 'android',
  appVersion?: string,
) {
  const { error } = await client().rpc('register_push_token', {
    push_token: token,
    target_device_id: deviceId,
    target_platform: platform,
    target_app_version: appVersion ?? null,
  });
  if (error) throw error;
}

export async function deleteMyAccount(appleAuthorizationCode?: string) {
  const { data, error } = await client().functions.invoke('delete-account', {
    body: { confirmation: 'DELETE', appleAuthorizationCode },
  });
  if (error) {
    const context = (error as { context?: Response }).context;
    if (context) {
      const payload = (await context
        .clone()
        .json()
        .catch(() => null)) as { error?: string } | null;
      if (payload?.error) throw new Error(payload.error);
    }
    throw error;
  }
  if (data?.deleted !== true) throw new Error('Account deletion was not confirmed.');
  return { appleRevocationPending: data.appleRevocationPending === true };
}

async function uploadPhoto(momentId: string, side: 1 | 2, prepared: Promise<PreparedPhoto>, assertOwner?: () => void) {
  const photo = await prepared;
  assertOwner?.();
  const { data: reservedPath, error: reservationError } = await withTimeout(client().rpc(
    'reserve_moment_photo_upload',
    {
      target_moment_id: momentId,
      photo_side: side,
      byte_size: photo.byteLength,
      mime_type: 'image/jpeg',
    },
  ), 10_000);
  assertOwner?.();
  if (reservationError) {
    // A previous attempt may have committed before its response arrived.
    const { data: existing } = await withTimeout(client().from('photos').select('id')
      .eq('moment_id', momentId).eq('side', side).maybeSingle(), 10_000);
    assertOwner?.();
    if (existing) return;
    throw reservationError;
  }
  const path = reservedPath as string;
  const startedAt = Date.now();
  await withRetry(async () => {
    assertOwner?.();
    const { error } = await withTimeout(
      client().storage.from('jello-photos').upload(path, photo.bytes, {
        contentType: 'image/jpeg',
        cacheControl: String(SIGNED_URL_TTL_SECONDS),
        upsert: true,
      }),
      15_000,
    );
    if (error) throw error;
  });
  assertOwner?.();
  await verifyContentSafety({ path });
  await withRetry(async () => {
    assertOwner?.();
    const { error } = await withTimeout(
      client().rpc('attach_moment_photo', {
        target_moment_id: momentId,
        photo_side: side,
        object_path: path,
        photo_width: photo.width,
        photo_height: photo.height,
      }),
      10_000,
    );
    if (error) throw error;
  });
  assertOwner?.();
  kickNotificationWorker();
  if (__DEV__)
    console.info('[photo-upload]', {
      side,
      bytes: photo.byteLength,
      elapsedMs: Date.now() - startedAt,
    });
}

export async function sendFirstSide(
  friendId: string,
  photo: PhotoRef,
  layout: MomentLayout,
  preparedPhoto?: Promise<PreparedPhoto>,
  requestKey = Crypto.randomUUID(),
  assertOwner?: () => void,
) {
  const prepared = preparedPhoto ?? preparePhoto(photo);
  assertOwner?.();
  const momentRequest = client().rpc('create_moment', {
    target_id: friendId,
    request_key: requestKey,
    selected_layout: layout,
  });
  const { data, error } = await withTimeout(momentRequest, 10_000);
  if (error) throw error;
  const momentId = data as string;
  await uploadPhoto(momentId, 1, prepared, assertOwner);
  return momentId;
}

export async function sendReply(
  momentId: string,
  photo: PhotoRef,
  preparedPhoto?: Promise<PreparedPhoto>,
  assertOwner?: () => void,
) {
  await uploadPhoto(momentId, 2, preparedPhoto ?? preparePhoto(photo), assertOwner);
}

export async function listMoments() {
  const accessVersion = photoAccessVersion;
  const { data, error } = await withTimeout(client().rpc('list_moments'), 8_000);
  if (error) throw error;
  if (accessVersion !== photoAccessVersion) return [];
  const moments = (data ?? []) as Moment[];
  const paths = [
    ...new Set(
      moments
        .flatMap((moment) => [moment.side_one_path, moment.side_two_path])
        .filter(Boolean) as string[],
    ),
  ];
  const avatarPaths = [
    ...new Set(
      moments
        .map((moment) => moment.other_avatar_path)
        .filter((path): path is string => typeof path === 'string' && !path.startsWith('http')),
    ),
  ];
  const [urls, avatarUrls] = await Promise.all([
    signedUrlsFor(paths, 'jello-photos', 8_000),
    signedUrlsFor(avatarPaths, 'avatars', 2_000).catch(() => new Map<string, string>()),
  ]);
  moments.forEach((moment) => {
    if (moment.other_avatar_path?.startsWith('https://'))
      avatarUrls.set(moment.other_avatar_path, moment.other_avatar_path);
  });
  const resolved = moments.map((moment) => ({
    ...moment,
    side_one_url: moment.side_one_path ? (urls.get(moment.side_one_path) ?? undefined) : undefined,
    side_two_url: moment.side_two_path ? (urls.get(moment.side_two_path) ?? undefined) : undefined,
    other_avatar_url: moment.other_avatar_path
      ? avatarUrls.get(moment.other_avatar_path)
      : undefined,
  }));
  if (accessVersion !== photoAccessVersion) return [];
  prefetchMomentImages(resolved);
  return resolved;
}

/** Shared plumbing for group photos (src/features/groups/api.ts): same bucket, limits, and safety gate. */
export const groupPhotoHelpers = {
  signedUrls: (paths: string[]) => (paths.length ? signedUrlsFor(paths, 'jello-photos', 8_000) : Promise.resolve(new Map<string, string>())),
  verify: (path: string) => verifyContentSafety({ path }),
  withRetry: <T>(operation: () => Promise<T>) => withRetry(operation),
  async upload(path: string, photo: PreparedPhoto) {
    await withRetry(async () => {
      const { error } = await withTimeout(
        client().storage.from('jello-photos').upload(path, photo.bytes, {
          contentType: 'image/jpeg',
          cacheControl: String(SIGNED_URL_TTL_SECONDS),
          upsert: true,
        }),
        15_000,
      );
      if (error) throw error;
    });
  },
};

/** Signed URLs for clip videos and posters (bucket jello-clips; Storage checks access). */
export const clipSignedUrls = (paths: string[]) =>
  (paths.length ? signedUrlsFor(paths, 'jello-clips', 8_000) : Promise.resolve(new Map<string, string>()));

/** Signs a mix of legacy photo paths and clip paths (clips live under <owner>/clips/ in jello-clips). */
export async function mediaSignedUrls(paths: string[]) {
  const clips = paths.filter((path) => path.includes('/clips/'));
  const photos = paths.filter((path) => !path.includes('/clips/'));
  const [clipUrls, photoUrls] = await Promise.all([
    clipSignedUrls(clips),
    photos.length ? signedUrlsFor(photos, 'jello-photos', 8_000) : Promise.resolve(new Map<string, string>()),
  ]);
  return new Map([...photoUrls, ...clipUrls]);
}

export function clearPhotoAccessCache() {
  photoAccessVersion += 1;
  signedPhotoUrls.clear();
  void Image.clearMemoryCache().catch(() => undefined);
}
