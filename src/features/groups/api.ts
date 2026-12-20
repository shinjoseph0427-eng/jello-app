import { supabase } from '@/lib/supabase';
import { groupPhotoHelpers, mediaSignedUrls, type PreparedPhoto } from '@/features/jello/api';

// Private friend groups (see supabase/migrations/20261219004300_friend_groups.sql).
// Every read and write goes through security-definer RPCs that check membership.

export type FriendGroup = {
  id: string;
  name: string;
  member_count: number;
  joined_at: string;
  last_post_at: string | null;
};

export type GroupMember = {
  user_id: string;
  display_name: string;
  username: string;
  avatar_path: string | null;
  joined_at: string;
};

export type GroupReaction = { user_id: string; emoji: GroupReactionEmoji };
export const groupReactionEmojis = ['❤️', '😂', '😮', '🔥', '👏'] as const;
export type GroupReactionEmoji = (typeof groupReactionEmojis)[number];

export type GroupPost = {
  id: string;
  owner_id: string;
  storage_path: string;
  width: number;
  height: number;
  created_at: string;
  reactions: GroupReaction[];
  reply_to_post_id: string | null;
  media_type: 'photo' | 'video';
  poster_path: string | null;
  duration_ms: number | null;
  /** Photo URL, or the poster still for a clip (what grids and covers show). */
  url?: string;
  /** Clip video URL (clips only). */
  video_url?: string;
};

export type GroupDay = { day: string; post_count: number; participant_count: number; cover_path: string | null };

export type GroupInvite = { group_id: string; group_name: string; member_count: number; inviter_name: string; already_member: boolean };

function client() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const listMyGroups = () => rpc<FriendGroup[]>('list_my_groups').then((rows) => rows ?? []);
export const createGroup = (name: string, memberIds: string[]) => rpc<string>('create_group', { group_name: name, member_ids: memberIds });
export const renameGroup = (groupId: string, name: string) => rpc<void>('rename_group', { target_group: groupId, group_name: name });
export const addGroupMembers = (groupId: string, memberIds: string[]) => rpc<number>('add_group_members', { target_group: groupId, member_ids: memberIds });
export const leaveGroup = (groupId: string) => rpc<void>('leave_group', { target_group: groupId });
export const listGroupMembers = (groupId: string) => rpc<GroupMember[]>('list_group_members', { target_group: groupId }).then((rows) => rows ?? []);
export const createGroupInvite = (groupId: string) => rpc<string>('create_group_invite', { target_group: groupId });
export const getGroupInvite = (token: string) => rpc<GroupInvite[]>('get_group_invite', { raw_token: token }).then((rows) => rows?.[0] ?? null);
export const acceptGroupInvite = (token: string) => rpc<string>('accept_group_invite', { raw_token: token });
export const setGroupReaction = (postId: string, emoji: GroupReactionEmoji | null) => rpc<void>('set_group_reaction', { target_post: postId, reaction: emoji });

export function groupInviteUrl(token: string) {
  return `https://jellotwosides.com/invite?group=${encodeURIComponent(token)}`;
}

/** Photos shared with a group in [since, until), with signed URLs (members only, enforced by Storage). */
export async function listGroupPosts(groupId: string, since: Date, until: Date): Promise<GroupPost[]> {
  const rows = await rpc<GroupPost[]>('list_group_posts', { target_group: groupId, since: since.toISOString(), until: until.toISOString() }) ?? [];
  const paths = rows.flatMap((row) => (row.media_type === 'video' ? [row.storage_path, row.poster_path ?? ''] : [row.storage_path]).filter(Boolean));
  const urls = await mediaSignedUrls([...new Set(paths)]);
  return rows.map((row) => row.media_type === 'video'
    ? { ...row, url: row.poster_path ? urls.get(row.poster_path) : undefined, video_url: urls.get(row.storage_path) }
    : { ...row, url: urls.get(row.storage_path) });
}

export async function listGroupDays(groupId: string, beforeDay?: string, limit = 30): Promise<(GroupDay & { cover_url?: string })[]> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const rows = await rpc<GroupDay[]>('list_group_days', { target_group: groupId, time_zone: timeZone, before_day: beforeDay ?? null, result_limit: limit }) ?? [];
  const urls = await mediaSignedUrls(rows.flatMap((row) => (row.cover_path ? [row.cover_path] : [])));
  return rows.map((row) => ({ ...row, cover_url: row.cover_path ? urls.get(row.cover_path) : undefined }));
}

/** Uploads one photo once and shares it with every selected group. */
export async function shareToGroups(groupIds: string[], prepared: Promise<PreparedPhoto>) {
  if (!groupIds.length) return 0;
  const photo = await prepared;
  const path = await rpc<string>('reserve_group_photo_upload', { byte_size: photo.byteLength, mime_type: 'image/jpeg' });
  await groupPhotoHelpers.upload(path, photo);
  await groupPhotoHelpers.verify(path);
  return groupPhotoHelpers.withRetry(() => rpc<number>('attach_group_photo', {
    object_path: path, photo_width: photo.width, photo_height: photo.height, group_ids: groupIds,
  }));
}

/** Local-day window [start, end) for `date` (defaults to today). */
export function dayWindow(date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}
