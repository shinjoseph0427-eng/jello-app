import { clipSignedUrls, wakeNotificationWorker } from '@/features/jello/api';
import { supabase } from '@/lib/supabase';
import type { ClipPaths } from '@/features/clips/api';
import type { ChainPromptKey } from './prompts';

export type ChainParticipant = { user_id: string; display_name: string; avatar_path: string | null; state: 'invited' | 'accepted' | 'contributed' | 'declined' | 'expired'; invited_by: string | null };
export type ChainReaction = 'heart' | 'laugh' | 'fire';
export type ChainContribution = {
  id: string; owner_id: string; display_name: string; avatar_path: string | null; position: number; storage_path: string; poster_path: string;
  duration_ms: number; width: number; height: number; capture_mode: 'video' | 'loop';
  /** Owner's consent for saved/shared videos; `exportable` is that consent from your point of view. */
  export_allowed: boolean; exportable: boolean; created_at: string;
  reactions: { heart: number; laugh: number; fire: number; mine: ChainReaction | null };
  video_url?: string; poster_url?: string;
};
export type Chain = {
  id: string; creator_id: string; creator_name: string; prompt_key: ChainPromptKey; title: string; instruction: string;
  target_count: number; status: 'active' | 'completed' | 'ended'; turn_status: 'waiting' | 'ready_to_pass' | 'declined' | 'expired' | 'completed';
  current_participant_id: string | null; current_participant_name: string | null; turn_expires_at: string | null;
  created_at: string; completed_at: string | null; participants: ChainParticipant[]; contributions: ChainContribution[];
  /** Open Thread: true once you accepted your place. Until then no clips are returned. */
  /** Open spots: slots minus moments minus live claims (older servers leave these out). */
  spots_left?: number; open_invites?: number; my_claim_expires_at?: string | null;
  my_state?: ChainParticipant['state'] | null; invite_open?: boolean; start_mode?: 'self' | 'group';
  can_view: boolean; contribution_count: number; my_position: number | null; is_last_contributor: boolean; passed_by_name: string | null;
};
export type ChainSummary = {
  id: string; title: string; status: Chain['status']; turn_status: Chain['turn_status']; current_participant_id: string | null;
  contribution_count: number; target_count: number; cover_path: string | null; cover_mode: 'video' | 'loop' | null;
  created_at: string; updated_at: string; cover_url?: string; cover_video_url?: string;
  /** You already added your moment (older servers leave this out). */
  i_added?: boolean;
  spots_left?: number;
  /** You can add your moment right now (joined, not added yet, a spot is free). */
  can_add?: boolean;
  /** You were passed this and haven't joined yet. */
  invited?: boolean;
  /** Up to 6 moments in reading order for the feed collage (older servers leave this out). */
  previews?: ChainPreview[];
};
export type ChainPreview = Pick<ChainContribution, 'id' | 'owner_id' | 'display_name' | 'avatar_path' | 'position' | 'storage_path' | 'poster_path' | 'capture_mode'>
  & { video_url?: string; poster_url?: string };
export type ChainInvite = { chain_id: string; chain_title: string; prompt_key: ChainPromptKey; instruction: string; inviter_name: string; expires_at: string };

function client() { if (!supabase) throw new Error('Supabase is not configured.'); return supabase; }
async function rpc<T>(name: string, args?: Record<string, unknown>) {
  const { data, error } = await client().rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as T;
}

export const createChain = (prompt: ChainPromptKey, title: string, instruction: string, targetCount = 5) =>
  rpc<string>('create_chain', { prompt, chain_title: title, recording_instruction: instruction, desired_count: targetCount });

export const createGroupChain = (title: string, slots: 5 | 10, memberIds: string[]) =>
  rpc<string>('create_group_chain', { chain_title: title, desired_count: slots, member_ids: memberIds });

export const startThreadWithClip = (paths: ClipPaths, friendIds: string[], title: string, captureMode: 'video' | 'loop' = 'video') =>
  rpc<string>('start_thread_with_clip', { ...paths, friend_ids: friendIds, chain_title: title, allow_export: true, capture_mode: captureMode })
    .then((value) => { wakeNotificationWorker(); return value; });

export const contributeChain = (paths: ClipPaths, chainId: string, exportAllowed = true, captureMode: 'video' | 'loop' = 'video') =>
  rpc<string>('contribute_chain', { target_chain: chainId, ...paths, allow_export: exportAllowed, capture_mode: captureMode })
    .then((value) => { wakeNotificationWorker(); return value; });
export const acceptChainTurn = (chainId: string) => rpc<void>('accept_chain_turn', { target_chain: chainId });
export const deleteChainClip = (contributionId: string) => rpc<void>('delete_chain_contribution', { target_contribution: contributionId });
export const reactToChainClip = (contributionId: string, reaction: ChainReaction | null) =>
  rpc<void>('react_chain_contribution', { target_contribution: contributionId, reaction });
export const setChainExportConsent = (contributionId: string, allowed: boolean) =>
  rpc<void>('set_chain_export_consent', { target_contribution: contributionId, allowed });
export const passChain = (chainId: string, userId: string) => rpc<void>('pass_chain', { target_chain: chainId, next_user: userId }).then((value) => { wakeNotificationWorker(); return value; });
/** Pass to several friends at once; first come, first served. */
export const passChainMany = (chainId: string, friendIds: string[]) =>
  rpc<number>('pass_chain_many', { target_chain: chainId, friend_ids: friendIds }).then((value) => { wakeNotificationWorker(); return value; });
/** Hold a spot for 10 minutes while you record. */
export const claimChainSlot = (chainId: string) => rpc<string>('claim_chain_slot', { target_chain: chainId });
export const declineChain = (chainId: string) => rpc<void>('decline_chain', { target_chain: chainId });
export const finishChain = (chainId: string) => rpc<void>('finish_chain', { target_chain: chainId }).then((value) => { wakeNotificationWorker(); return value; });
export const createChainInvite = (chainId: string) => rpc<string>('create_chain_invite', { target_chain: chainId });
export const getChainInvite = (token: string) => rpc<ChainInvite[]>('get_chain_invite', { raw_token: token }).then((rows) => rows?.[0] ?? null);
export const acceptChainInvite = (token: string) => rpc<string>('accept_chain_invite', { raw_token: token }).then((value) => { wakeNotificationWorker(); return value; });
export const chainInviteUrl = (token: string) => `https://jellotwosides.com/invite/chain/${encodeURIComponent(token)}`;

export async function getChain(chainId: string): Promise<Chain | null> {
  const chain = await rpc<Chain | null>('get_chain', { target_chain: chainId });
  if (!chain) return null;
  const paths = chain.contributions.flatMap((item) => [item.storage_path, item.poster_path]);
  const urls = await clipSignedUrls(paths);
  // Storage refuses to sign clips that were reported by you or taken down after reports, so a
  // contribution without a URL is hidden: leave it out of the album rather than show a hole.
  return {
    ...chain,
    contributions: chain.contributions
      .map((item) => ({ ...item, video_url: urls.get(item.storage_path), poster_url: urls.get(item.poster_path) }))
      .filter((item) => Boolean(item.video_url)),
  };
}

export async function listMyChains(): Promise<ChainSummary[]> {
  const rows = await rpc<ChainSummary[]>('list_my_chains') ?? [];
  // Covers are posters; the clip itself sits next to it with the same name (.mp4).
  const videoOf = (path: string) => path.replace(/\.jpg$/, '.mp4');
  // One signing request for every cover and preview on the page.
  const urls = await clipSignedUrls(rows.flatMap((item) => [
    ...(item.cover_path ? [item.cover_path, videoOf(item.cover_path)] : []),
    ...(item.previews ?? []).flatMap((clip) => [clip.storage_path, clip.poster_path]),
  ]));
  return rows.map((item) => ({
    ...item,
    cover_url: item.cover_path ? urls.get(item.cover_path) : undefined,
    cover_video_url: item.cover_path ? urls.get(videoOf(item.cover_path)) : undefined,
    // Same rule as getChain: a clip storage refuses to sign (reported, taken down) is left out.
    previews: item.previews?.map((clip) => ({ ...clip, video_url: urls.get(clip.storage_path), poster_url: urls.get(clip.poster_path) }))
      .filter((clip) => Boolean(clip.video_url)),
  }));
}
