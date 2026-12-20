import type { Moment } from '@/features/jello/api';

/** A single full-layout photo shared on its own (no second side expected). */
export function isFullScreenPhoto(moment: Moment) {
  return moment.layout === 'full' && moment.status === 'waiting_for_friend' && Boolean(moment.side_one_url && !moment.side_two_path);
}

export type LatestPhoto = { path: string; url: string; takenAt: number };

/**
 * Newest photo each person contributed to a moment the current user can see.
 * Side one belongs to the initiator, side two to the responder.
 */
export function latestPhotoByPerson(moments: Moment[]) {
  const latest = new Map<string, LatestPhoto>();
  const consider = (owner: string, path: string | null, url: string | undefined, at: string | null) => {
    if (!path || !url || !at) return;
    const takenAt = Date.parse(at);
    if (!Number.isFinite(takenAt)) return;
    const current = latest.get(owner);
    if (!current || takenAt > current.takenAt) latest.set(owner, { path, url, takenAt });
  };
  for (const moment of moments) {
    if (moment.status === 'cancelled' || moment.status === 'failed') continue;
    consider(moment.initiator_id, moment.side_one_path, moment.side_one_url, moment.created_at);
    consider(moment.responder_id, moment.side_two_path, moment.side_two_url, moment.completed_at ?? moment.created_at);
  }
  return latest;
}
