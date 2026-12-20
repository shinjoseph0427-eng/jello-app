import { clipSignedUrls, wakeNotificationWorker } from '@/features/jello/api';
import { supabase } from '@/lib/supabase';
import type { ClipPaths } from '@/features/clips/api';
import type { ChainPromptKey } from './prompts';

export type ChainParticipant = { user_id: string; display_name: string; avatar_path: string | null; state: 'invited' | 'accepted' | 'contributed' | 'declined' | 'expired'; invited_by: string | null };
export type ChainContribution = { id: string; owner_id: string; display_name: string; position: number; storage_path: string; poster_path: string; duration_ms: number; width: number; height: number; exportable: boolean; created_at: string; video_url?: string; poster_url?: string };
export type Chain = {
  id: string; creator_id: string; creator_name: string; prompt_key: ChainPromptKey; title: string; instruction: string;
  target_count: number; status: 'active' | 'completed' | 'ended'; turn_status: 'waiting' | 'ready_to_pass' | 'declined' | 'expired' | 'completed';
  current_participant_id: string | null; current_participant_name: string | null; turn_expires_at: string | null;
  created_at: string; completed_at: string | null; participants: ChainParticipant[]; contributions: ChainContribution[];
  /** Mystery: before the reveal, contributions/participants only contain you. */
  revealed: boolean; contribution_count: number; my_position: number | null; is_last_contributor: boolean; passed_by_name: string | null;
};
export type ChainSummary = { id: string; title: string; status: Chain['status']; turn_status: Chain['turn_status']; current_participant_id: string | null; contribution_count: number; cover_path: string | null; updated_at: string; cover_url?: string; cover_video_url?: string };
export type ChainInvite = { chain_id: string; chain_title: string; prompt_key: ChainPromptKey; instruction: string; inviter_name: string; expires_at: string };

function client() { if (!supabase) throw new Error('Supabase is not configured.'); return supabase; }
async function rpc<T>(name: string, args?: Record<string, unknown>) {
  const { data, error } = await client().rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as T;
}

export const createChain = (prompt: ChainPromptKey, title: string, instruction: string, targetCount = 5) =>
  rpc<string>('create_chain', { prompt, chain_title: title, recording_instruction: instruction, desired_count: targetCount });

export const contributeChain = (paths: ClipPaths, chainId: string, exportAllowed = true) =>
  rpc<string>('contribute_chain', { target_chain: chainId, ...paths, allow_export: exportAllowed });
export const passChain = (chainId: string, userId: string) => rpc<void>('pass_chain', { target_chain: chainId, next_user: userId }).then((value) => { wakeNotificationWorker(); return value; });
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
  return { ...chain, contributions: chain.contributions.map((item) => ({ ...item, video_url: urls.get(item.storage_path), poster_url: urls.get(item.poster_path) })) };
}

export async function listMyChains(): Promise<ChainSummary[]> {
  const rows = await rpc<ChainSummary[]>('list_my_chains') ?? [];
  // Covers are posters; the clip itself sits next to it with the same name (.mp4).
  const videoOf = (path: string) => path.replace(/\.jpg$/, '.mp4');
  const urls = await clipSignedUrls(rows.flatMap((item) => item.cover_path ? [item.cover_path, videoOf(item.cover_path)] : []));
  return rows.map((item) => ({
    ...item,
    cover_url: item.cover_path ? urls.get(item.cover_path) : undefined,
    cover_video_url: item.cover_path ? urls.get(videoOf(item.cover_path)) : undefined,
  }));
}
