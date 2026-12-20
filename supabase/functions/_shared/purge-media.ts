import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const buckets = ['chat-media', 'avatars', 'jello-photos', 'jello-clips'];

export async function purgeQueuedMedia(admin: SupabaseClient, accountId?: string) {
  let query = admin.from('media_deletion_queue').select('path,bucket_id').eq('status', 'pending')
    .order('requested_at').limit(500);
  if (accountId) query = query.eq('deletion_account_id', accountId);
  const { data: queued, error } = await query;
  if (error) throw error;
  let removed = 0;
  for (const bucket of buckets) {
    const paths = (queued ?? []).filter((item) => item.bucket_id === bucket).map((item) => item.path);
    if (!paths.length) continue;
    const { error: removeError } = await admin.storage.from(bucket).remove(paths);
    if (removeError) throw removeError;
    const { error: completeError } = await admin.rpc('complete_media_deletions', { deleted_paths: paths });
    if (completeError) throw completeError;
    removed += paths.length;
  }
  return { queued: queued?.length ?? 0, removed };
}
