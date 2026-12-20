import { useSyncExternalStore } from 'react';
import { chainDeliveryPending, subscribeClipOutbox } from '@/features/clips/outbox';
import type { Chain, ChainSummary } from './api';

/**
 * Thread rules: open spots, first come first served. The server enforces the same ones
 * (supabase/migrations/20261220004900).
 * - Self start: 5 spots. Group start: 5 or 10, friends added up front are members.
 * - Spots left = slots - moments - live claims. Nobody holds "the turn": anyone in the Thread
 *   who hasn't added may add while a spot is left.
 * - Starting to record claims a spot for 10 minutes, so a clip is never lost to someone faster.
 * - Pass: anyone who added (or the creator) can pass while spots are left. Group start: friends
 *   for every open spot (open invitations within twice the spots left). Self start: a relay,
 *   each person passes to 2 friends at a time. Invitations last 24 hours.
 * - The last spot filled completes the Thread; then nothing can be claimed, added, passed or joined.
 */
export const SELF_START_SLOTS = 5;
export const GROUP_SLOT_OPTIONS = [5, 10] as const;
export const CLAIM_MINUTES = 10;

export const spotsLeft = (chain: Chain) =>
  chain.spots_left ?? Math.max(0, chain.target_count - chain.contribution_count);
export const chainFull = (chain: Chain) => chain.status !== 'active' || spotsLeft(chain) <= 0;
const holdsClaim = (chain: Chain) => Boolean(chain.my_claim_expires_at && Date.parse(chain.my_claim_expires_at) > Date.now());

/** You can add your moment now: joined, not added yet, and a spot is free (or you hold one). */
export const canAddMoment = (chain: Chain) =>
  chain.status === 'active' && chain.can_view && chain.my_position === null && (spotsLeft(chain) > 0 || holdsClaim(chain));

/** You can pass it on: you're the creator or added a moment, and a spot is left. */
export const canPassChain = (chain: Chain, me: string | undefined) =>
  chain.status === 'active' && (chain.my_position !== null || chain.creator_id === me) && spotsLeft(chain) > 0;

/** Self start is a relay: each person passes to at most this many friends at a time. */
export const RELAY_PASS_LIMIT = 2;

/**
 * How many more friends you can invite right now.
 * Group start: every open spot (up to twice the spots left). Self start: 2 of your own at a time.
 */
export function invitesAvailable(chain: Chain, me: string | undefined) {
  const total = Math.max(0, spotsLeft(chain) * 2 - (chain.open_invites ?? 0));
  if (chain.start_mode !== 'self') return total;
  const mine = chain.participants.filter((p) => p.invited_by === me && p.state === 'invited').length;
  return Math.min(total, Math.max(0, RELAY_PASS_LIMIT - mine));
}

/** People already in the Thread (or invited by you), so the pass list leaves them out. */
export function peopleInChain(chain: Chain) {
  const people = new Set(chain.participants.filter((p) => p.state !== 'declined' && p.state !== 'expired').map((p) => p.user_id));
  people.add(chain.creator_id);
  chain.contributions.forEach((clip) => people.add(clip.owner_id));
  return people;
}

/** Feed card: you can add right now (falls back for older servers). */
export const summaryCanAdd = (chain: ChainSummary) =>
  chain.can_add ?? (chain.status === 'active' && !chain.i_added && chain.contribution_count < chain.target_count);

/**
 * Right after you send your moment, show the Thread as the server will: your spot filled,
 * without waiting for the upload. The outbox refreshes it when it lands.
 */
export function withMyMomentSent(chain: Chain): Chain {
  if (chain.my_position !== null) return chain;
  const count = chain.contribution_count + 1;
  const done = count >= chain.target_count;
  const left = holdsClaim(chain) ? spotsLeft(chain) : Math.max(0, spotsLeft(chain) - 1);
  return {
    ...chain,
    contribution_count: count,
    my_position: count,
    is_last_contributor: true,
    spots_left: done ? 0 : left,
    my_claim_expires_at: null,
    status: done ? 'completed' : chain.status,
  };
}

/** The Thread as you should see it: if your moment is still uploading, it already counts. */
export function useChainView(chain: Chain | null | undefined, chainId: string) {
  const pending = useSyncExternalStore(subscribeClipOutbox, () => chainDeliveryPending(chainId));
  return chain && pending ? withMyMomentSent(chain) : chain;
}
