import { createClient } from 'npm:@supabase/supabase-js@2';
import { purgeQueuedMedia } from '../_shared/purge-media.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const url = Deno.env.get('SUPABASE_URL');
  if (!serviceKey || !url) return json({ error: 'Server configuration missing' }, 500);
  if (request.headers.get('authorization') !== `Bearer ${serviceKey}`)
    return json({ error: 'Unauthorized' }, 401);

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: expired, error } = await admin
    .rpc('claim_expired_media_uploads', { batch_size: 500 });
  if (error) return json({ error: error.message }, 500);

  let removed = 0;
  for (const bucket of ['chat-media', 'avatars', 'jello-photos', 'jello-clips']) {
    const claimed = ((expired ?? []) as { path: string; bucket_id: string; cleanup_claimed_at: string }[])
      .filter((item) => item.bucket_id === bucket);
    const paths = claimed.map((item) => item.path);
    const claimTime = claimed[0]?.cleanup_claimed_at;
    if (!claimTime) continue;
    const { error: removeError } = await admin.storage.from(bucket).remove(paths);
    if (removeError) return json({ error: removeError.message, removed }, 500);
    const { error: finishError } = await admin.from('media_upload_reservations')
      .update({ status: 'expired' }).in('path', paths).eq('bucket_id', bucket)
      .eq('status', 'purging').eq('cleanup_claimed_at', claimTime);
    if (finishError) return json({ error: finishError.message, removed }, 500);
    removed += paths.length;
  }
  let queued = 0;
  try {
    const result = await purgeQueuedMedia(admin);
    queued = result.queued;
    removed += result.removed;
  } catch {
    return json({ error: 'Queued media cleanup will retry', removed }, 500);
  }
  await admin
    .from('user_rate_windows')
    .delete()
    .lt('window_start', new Date(Date.now() - 2 * 86_400_000).toISOString());
  return json({ scanned: expired?.length ?? 0, queued, removed });
});
