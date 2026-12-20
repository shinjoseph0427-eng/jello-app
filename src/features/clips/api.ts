import { File } from 'expo-file-system';
import { supabase } from '@/lib/supabase';
import { clipSignedUrls } from '@/features/jello/api';

// 3-second clips, Together, Same Moment, Rewind and preferences
// (see supabase/migrations/20261219004400_together_rewind.sql and functions/verify-clip).

export type ReactionEmoji = '❤️' | '😂' | '😮' | '🔥' | '👏';
export const reactionEmojis: ReactionEmoji[] = ['❤️', '😂', '😮', '🔥', '👏'];
export type Reaction = { user_id: string; emoji: ReactionEmoji };

export type ClipPaths = { video_path: string; poster_path: string };

export type TogetherParticipant = { user_id: string; slot: number; display_name: string; avatar_path: string | null; declined: boolean };
export type TogetherContribution = {
  id: string;
  owner_id: string;
  media_type: 'photo' | 'video';
  storage_path: string;
  poster_path: string | null;
  duration_ms: number | null;
  width: number;
  height: number;
  created_at: string;
  reactions: Reaction[];
  video_url?: string;
  poster_url?: string;
};
export type TogetherSession = {
  id: string;
  kind: 'together' | 'same_moment';
  created_by: string | null;
  created_at: string;
  expires_at: string | null;
  participants: TogetherParticipant[];
  contributions: TogetherContribution[];
};

export type RewindPeriod = 'day' | 'week';
export type RewindSummary = { id: string; period: RewindPeriod; period_start: string; period_end: string; clip_count: number; cover_path: string | null; cover_url?: string };
export type RewindClipRow = {
  id: string;
  owner_id: string;
  display_name: string;
  storage_path: string;
  poster_path: string | null;
  duration_ms: number | null;
  width: number;
  height: number;
  created_at: string;
  exportable: boolean;
  video_url?: string;
  poster_url?: string;
};
export type RewindDetail = { id: string; group_id: string; group_name: string; period: RewindPeriod; period_start: string; period_end: string; clips: RewindClipRow[] };

export type NotificationCategory = 'friends' | 'groups' | 'together' | 'same_moment' | 'replies' | 'reactions' | 'rewind' | 'nudges';
export type ReportReason = 'nudity' | 'harassment' | 'violence' | 'impersonation' | 'spam' | 'other';

export class ClipSharingUnavailableError extends Error {
  constructor() {
    super('Video sharing isn’t available yet');
  }
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) {
    if (error.message === 'Video sharing isn’t available yet') throw new ClipSharingUnavailableError();
    throw Object.assign(new Error(error.message), { code: error.code });
  }
  return data as T;
}

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

// ---------------------------------------------------------------------------------------------
// Upload: reserve → upload video + poster → server verification (≤ 3 s) → attach via an RPC

export const videoSharingAvailable = () => rpc<boolean>('video_sharing_available').catch(() => false);

export const reserveClipUpload = (videoBytes: number, posterBytes: number) =>
  rpc<ClipPaths>('reserve_clip_upload', { video_bytes: videoBytes, poster_bytes: posterBytes });

export async function uploadClipFiles(paths: ClipPaths, videoUri: string, posterUri: string) {
  const storage = client().storage.from('jello-clips');
  const [video, poster] = await Promise.all([new File(videoUri).arrayBuffer(), new File(posterUri).arrayBuffer()]);
  const results = await Promise.all([
    // Paths are unique per upload and never rewritten, so the files are immutable: let every cache keep them.
    storage.upload(paths.video_path, video, { contentType: 'video/mp4', cacheControl: '31536000', upsert: true }),
    storage.upload(paths.poster_path, poster, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: true }),
  ]);
  const failed = results.find((result) => result.error);
  if (failed?.error) throw failed.error;
}

export async function verifyClip(paths: ClipPaths) {
  const { data, error } = await client().functions.invoke('verify-clip', { body: paths });
  if (error) {
    const context = (error as { context?: Response }).context;
    const body = await context?.json?.().catch(() => null) as { error?: string; code?: string } | null;
    throw Object.assign(new Error(body?.error ?? 'Clip check unavailable'), { code: body?.code ?? (context?.status === 409 ? 'reservation_expired' : undefined) });
  }
  return data as { ok: true; duration_ms: number; width: number; height: number };
}

export const shareClipToGroups = (paths: ClipPaths, groupIds: string[]) =>
  rpc<number>('share_clip_to_groups', { ...paths, group_ids: groupIds });

export const startTogether = (paths: ClipPaths, friendIds: string[], kind: 'together' | 'same_moment') =>
  rpc<string>('start_together', { participant_ids: friendIds, session_kind: kind, ...paths });

export const contributeTogether = (paths: ClipPaths, sessionId: string) =>
  rpc<string>('contribute_together', { target_session: sessionId, ...paths });

export const attachGroupClipReply = (paths: ClipPaths, postId: string) =>
  rpc<string>('attach_group_clip_reply', { ...paths, reply_to: postId });

// ---------------------------------------------------------------------------------------------
// Together

async function withClipUrls<T extends { storage_path: string; poster_path: string | null; media_type?: string }>(rows: T[]) {
  const paths = rows.flatMap((row) => [row.storage_path, row.poster_path ?? ''].filter(Boolean));
  const urls = await clipSignedUrls([...new Set(paths)]);
  return rows.map((row) => ({ ...row, video_url: urls.get(row.storage_path), poster_url: row.poster_path ? urls.get(row.poster_path) : undefined }));
}

export async function listTogetherSessions(options: { sessionId?: string; before?: string; limit?: number } = {}) {
  const rows = await rpc<TogetherSession[]>('list_together_sessions', {
    target_session: options.sessionId ?? null,
    before_time: options.before ?? null,
    result_limit: options.limit ?? 20,
  }) ?? [];
  const contributions = rows.flatMap((row) => row.contributions.filter((item) => item.media_type === 'video'));
  const signed = new Map((await withClipUrls(contributions)).map((item) => [item.id, item]));
  return rows.map((row) => ({ ...row, contributions: row.contributions.map((item) => signed.get(item.id) ?? item) }));
}

export const getTogetherSession = (sessionId: string) =>
  listTogetherSessions({ sessionId, limit: 1 }).then((rows) => rows[0] ?? null);
export const declineTogether = (sessionId: string) => rpc<void>('decline_together', { target_session: sessionId });
export const setTogetherReaction = (contributionId: string, emoji: ReactionEmoji | null) =>
  rpc<void>('set_together_reaction', { target_contribution: contributionId, reaction: emoji });

/** Same Moment closes 5 minutes after it starts (the server allows a short grace for uploads). */
export function sameMomentRemainingMs(session: Pick<TogetherSession, 'kind' | 'expires_at'>, now: number) {
  if (session.kind !== 'same_moment' || !session.expires_at) return null;
  return Math.max(0, new Date(session.expires_at).getTime() - now);
}

// ---------------------------------------------------------------------------------------------
// Groups: clip URLs, removal, reports

export { withClipUrls as signClipRows };
export const deleteGroupPost = (postId: string) => rpc<void>('delete_group_post', { target_post: postId });
export const reportSharedMedia = (kind: 'group_post' | 'together' | 'chain', id: string, reason: ReportReason, details?: string) =>
  rpc<string>('report_shared_media', { target_kind: kind, target_id: id, report_reason: reason, report_details: details ?? null });

// ---------------------------------------------------------------------------------------------
// Rewind

export const ensureRewind = (groupId: string, period: RewindPeriod) =>
  rpc<string | null>('ensure_rewind', { target_group: groupId, rewind_period: period, time_zone: timeZone() });

export async function listRewinds(groupId: string): Promise<RewindSummary[]> {
  const rows = await rpc<RewindSummary[]>('list_rewinds', { target_group: groupId }) ?? [];
  const urls = await clipSignedUrls(rows.flatMap((row) => (row.cover_path ? [row.cover_path] : [])));
  return rows.map((row) => ({ ...row, cover_url: row.cover_path ? urls.get(row.cover_path) : undefined }));
}

export async function getRewind(rewindId: string): Promise<RewindDetail | null> {
  const rows = await rpc<RewindDetail[]>('get_rewind', { target_rewind: rewindId });
  const row = rows?.[0];
  if (!row) return null;
  return { ...row, clips: await withClipUrls(row.clips) };
}

// ---------------------------------------------------------------------------------------------
// Preferences

export const getNotificationPreferences = () =>
  rpc<{ category: NotificationCategory; enabled: boolean }[]>('get_notification_preferences').then((rows) => rows ?? []);
export const setNotificationPreference = (category: NotificationCategory, enabled: boolean) =>
  rpc<void>('set_notification_preference', { pref_category: category, pref_enabled: enabled });
export const getRewindExportConsent = () =>
  rpc<{ allow_rewind_export: boolean }[]>('get_media_preferences').then((rows) => rows?.[0]?.allow_rewind_export ?? true);
export const setRewindExportConsent = (allowed: boolean) => rpc<void>('set_rewind_export_consent', { allowed });
