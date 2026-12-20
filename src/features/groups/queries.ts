import { queryOptions } from '@tanstack/react-query';
import { dayWindow, listGroupDays, listGroupMembers, listGroupPosts, listMyGroups, type GroupMember, type GroupPost } from './api';

export const groupsQuery = (userId: string | undefined) => queryOptions({
  queryKey: ['groups', userId],
  queryFn: listMyGroups,
  enabled: Boolean(userId),
  staleTime: 20_000,
});

export const groupMembersQuery = (groupId: string | undefined) => queryOptions({
  queryKey: ['group-members', groupId],
  queryFn: () => listGroupMembers(groupId!),
  enabled: Boolean(groupId),
  staleTime: 30_000,
});

/** Posts for one local day (`dayKey` = YYYY-MM-DD, local time). */
export const groupDayPostsQuery = (groupId: string | undefined, dayKey: string) => queryOptions({
  queryKey: ['group-posts', groupId, dayKey],
  queryFn: () => {
    const [year, month, day] = dayKey.split('-').map(Number);
    const { start, end } = dayWindow(new Date(year!, month! - 1, day!));
    return listGroupPosts(groupId!, start, end);
  },
  enabled: Boolean(groupId),
  staleTime: 15_000,
  // Signed URLs last ~2h; refresh well before they lapse.
  refetchInterval: 30 * 60_000,
});

export const groupDaysQuery = (groupId: string | undefined) => queryOptions({
  queryKey: ['group-days', groupId],
  queryFn: () => listGroupDays(groupId!, undefined, 60),
  enabled: Boolean(groupId),
  staleTime: 60_000,
});

export function localDayKey(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export type GroupSlot = {
  member: GroupMember;
  isMe: boolean;
  /** Newest post by this member in the period; undefined means "Waiting..." (never an older photo). */
  latest?: GroupPost;
  posts: GroupPost[];
};

/**
 * One slot per member, in a stable order (join order, me first), so a new photo only changes
 * its owner's slot. Members who left keep no slot; their photos stay in the day history.
 */
export function buildGroupSlots(members: GroupMember[], posts: GroupPost[], userId: string | undefined): GroupSlot[] {
  const byOwner = new Map<string, GroupPost[]>();
  for (const post of posts) {
    const list = byOwner.get(post.owner_id) ?? [];
    list.push(post);
    byOwner.set(post.owner_id, list);
  }
  const ordered = [...members].sort((a, b) => Number(b.user_id === userId) - Number(a.user_id === userId));
  return ordered.map((member) => {
    const own = (byOwner.get(member.user_id) ?? []).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    return { member, isMe: member.user_id === userId, latest: own[0], posts: own };
  });
}
