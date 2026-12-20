import { Share } from 'react-native';
import { createFriendInvite } from '@/features/jello/api';
import { track } from '@/lib/analytics';

export const INVITE_BASE_URL = 'https://jellotwosides.com/invite';

export function inviteUrl(token: string) {
  return `${INVITE_BASE_URL}?token=${encodeURIComponent(token)}`;
}

/** Creates a personal invite link and opens the native share sheet. Returns true if shared. */
export async function shareInviteLink(source: string) {
  track('invite_tapped', { source });
  const url = inviteUrl(await createFriendInvite());
  const result = await Share.share({ message: `get on jello w me 👀 live it, share it, rewind it. tap to add me: ${url}` });
  if (result.action === Share.sharedAction) {
    track('invite_shared', { source, activity: result.activityType ?? null });
    return true;
  }
  return false;
}
