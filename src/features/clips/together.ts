import type { TogetherContribution, TogetherParticipant, TogetherSession } from './api';

export type TogetherStatus = 'your_turn' | 'waiting' | 'complete' | 'ended';
export const togetherStatusLabel: Record<TogetherStatus, string> = {
  your_turn: 'Your turn',
  waiting: 'Waiting',
  complete: 'Moment complete',
  ended: 'Moment closed',
};

export function togetherStatus(session: TogetherSession, userId: string | undefined, now: number): TogetherStatus {
  const contributed = new Set(session.contributions.map((item) => item.owner_id));
  const active = session.participants.filter((person) => !person.declined);
  if (active.length > 0 && active.every((person) => contributed.has(person.user_id))) return 'complete';
  const closed = session.kind === 'same_moment' && session.expires_at && Date.parse(session.expires_at) + 30_000 < now;
  if (closed) return 'ended';
  if (userId && !contributed.has(userId) && active.some((person) => person.user_id === userId)) return 'your_turn';
  return 'waiting';
}

export type TogetherSlot = { participant: TogetherParticipant; contribution?: TogetherContribution; isMe: boolean };

/** One slot per participant in their fixed position, so new clips never reshuffle the layout. */
export function togetherSlots(session: TogetherSession, userId: string | undefined): TogetherSlot[] {
  const byOwner = new Map(session.contributions.map((item) => [item.owner_id, item]));
  return [...session.participants]
    .sort((a, b) => a.slot - b.slot)
    .map((participant) => ({ participant, contribution: byOwner.get(participant.user_id), isMe: participant.user_id === userId }));
}

export function formatCountdown(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function togetherTitle(session: TogetherSession, userId: string | undefined) {
  const others = session.participants.filter((person) => person.user_id !== userId).map((person) => person.display_name);
  if (!others.length) return 'Together';
  if (others.length <= 2) return others.join(' & ');
  return `${others.slice(0, 2).join(', ')} +${others.length - 2}`;
}
