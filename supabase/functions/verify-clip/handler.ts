import { createClient } from 'npm:@supabase/supabase-js@2';
import { isJpeg, readMp4 } from './mp4.ts';

// Verifies an uploaded 3-second clip before it can be attached anywhere:
//   owner + reservation check → MP4 header parse (duration ≤ 3.2 s, has video) → poster is a JPEG
//   → clip_verifications row (moderation_status 'unreviewed').
// Automated video moderation is not part of this function yet: sharing an unreviewed clip is
// gated in the database (video_sharing_settings). Moderation can later set moderation_status.

const json = (body: object, status = 200) => Response.json(body, { status });
export const MAX_CLIP_MS = 3200;
const MAX_VIDEO_BYTES = 10 * 1024 * 1024;
const MAX_POSTER_BYTES = 1024 * 1024;

export async function handleVerifyClip(request: Request, requestFetch = fetch, getEnv = (name: string) => Deno.env.get(name)) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return json({ error: 'Unauthorized' }, 401);
  const url = getEnv('SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return json({ error: 'Clip check unavailable' }, 503);

  let body: { video_path?: unknown; poster_path?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }
  const videoPath = typeof body.video_path === 'string' ? body.video_path : '';
  const posterPath = typeof body.poster_path === 'string' ? body.poster_path : '';

  try {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: requestFetch } });
    const { data: identity, error: authError } = await admin.auth.getUser(token);
    const owner = identity.user?.id;
    if (authError || !owner) return json({ error: 'Unauthorized' }, 401);

    const prefix = `${owner}/clips/`;
    if (!videoPath.startsWith(prefix) || !videoPath.endsWith('.mp4') || videoPath.includes('..')
      || posterPath !== videoPath.replace(/\.mp4$/, '.jpg')) {
      return json({ error: 'Invalid clip path' }, 400);
    }

    const { data: existing } = await admin.from('clip_verifications')
      .select('duration_ms,width,height').eq('video_path', videoPath).eq('owner_id', owner).maybeSingle();
    if (existing) return json({ ok: true, ...existing });

    const { data: reservations, error: reservationError } = await admin.from('media_upload_reservations')
      .select('path,status,expires_at,expected_bytes')
      .eq('owner_id', owner).eq('bucket_id', 'jello-clips').in('path', [videoPath, posterPath]);
    if (reservationError) throw reservationError;
    const active = (reservations ?? []).filter((item) => item.status === 'reserved' && new Date(item.expires_at) > new Date());
    if (active.length !== 2) return json({ error: 'Upload reservation expired' }, 409);

    const [video, poster] = await Promise.all([
      admin.storage.from('jello-clips').download(videoPath),
      admin.storage.from('jello-clips').download(posterPath),
    ]);
    if (video.error || !video.data || poster.error || !poster.data) return json({ error: 'Clip upload not found' }, 404);
    const videoBytes = new Uint8Array(await video.data.arrayBuffer());
    const posterBytes = new Uint8Array(await poster.data.arrayBuffer());
    if (videoBytes.byteLength < 1 || videoBytes.byteLength > MAX_VIDEO_BYTES) return json({ error: 'Clip is too large' }, 413);
    if (posterBytes.byteLength < 1 || posterBytes.byteLength > MAX_POSTER_BYTES || !isJpeg(posterBytes))
      return json({ error: 'Preview image failed validation' }, 422);

    const info = readMp4(videoBytes);
    if (!info || !info.hasVideo || info.width < 1 || info.height < 1) return json({ error: 'Clip format isn’t supported' }, 422);
    if (info.durationMs < 1 || info.durationMs > MAX_CLIP_MS) return json({ error: 'Clips can be up to 3 seconds', code: 'too_long' }, 422);

    const { error: insertError } = await admin.from('clip_verifications').insert({
      video_path: videoPath,
      owner_id: owner,
      poster_path: posterPath,
      duration_ms: info.durationMs,
      width: info.width,
      height: info.height,
      byte_size: videoBytes.byteLength,
    });
    if (insertError && insertError.code !== '23505') throw insertError;
    return json({ ok: true, duration_ms: info.durationMs, width: info.width, height: info.height });
  } catch {
    return json({ error: 'Clip check unavailable' }, 503);
  }
}
