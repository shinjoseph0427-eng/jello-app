import { createClient } from 'npm:@supabase/supabase-js@2';

const json = (body: object, status = 200) => Response.json(body, { status });
const sharingPolicyVersion = 1;
const consentRequired = () => json({ error: 'Moderation consent required', code: 'consent_required' }, 403);

async function openAI(requestFetch: typeof fetch, path: string, key: string, body: FormData | object) {
  const headers = new Headers({ Authorization: `Bearer ${key}` });
  if (!(body instanceof FormData)) headers.set('content-type', 'application/json');
  const response = await requestFetch(`https://api.openai.com/v1/${path}`, {
    method: 'POST',
    headers,
    body: body instanceof FormData ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(18_000),
  });
  if (!response.ok) throw new Error('Safety provider unavailable');
  return await response.json();
}

async function textKey(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return 'text:' + Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function jpegDataUrl(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  const parts: string[] = [];
  // Each segment ends on a full three-byte group so only the final segment pads.
  for (let offset = 0; offset < bytes.length; offset += 24_576) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24_576))));
  }
  return 'data:image/jpeg;base64,' + parts.join('');
}

export async function handleModeration(request: Request, requestFetch = fetch, getEnv = (name: string) => Deno.env.get(name)) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return json({ error: 'Unauthorized' }, 401);
  const url = getEnv('SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const providerKey = getEnv('CONTENT_MODERATION_OPENAI_API_KEY');
  if (!url || !serviceKey || !providerKey) return json({ error: 'Safety check unavailable' }, 503);

  try {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: requestFetch } });
    const { data: identity, error: authError } = await admin.auth.getUser(token);
    const owner = identity.user?.id;
    if (authError || !owner) return json({ error: 'Unauthorized' }, 401);
    const { data: settings } = await admin.from('content_moderation_settings').select('enabled,review_only').single();
    if (!settings?.enabled && !(settings?.review_only && identity.user?.app_metadata.review_demo === true))
      return json({ error: 'Safety check unavailable' }, 503);
    const hasConsent = async () => {
      const { data, error } = await admin.from('content_moderation_consents')
        .select('policy_version').eq('owner_id', owner).eq('policy_version', sharingPolicyVersion).maybeSingle();
      if (error) throw new Error('Safety preference unavailable');
      return data?.policy_version === sharingPolicyVersion;
    };
    if (!await hasConsent()) return consentRequired();

    const payload = await request.json().catch(() => null);
    if (!payload || typeof payload !== 'object') return json({ error: 'Invalid content' }, 400);
    const { data: allowed, error: budgetError } = await admin.rpc('reserve_moderation_budget', { actor_id: owner });
    if (budgetError) return json({ error: 'Safety check unavailable' }, 503);
    if (!allowed) return json({ error: 'Too many safety checks. Try again shortly.' }, 429);
    let contentKey: string;
    let input: string | { type: 'image_url'; image_url: { url: string } }[];
    let reservation: { bucket_id: string; path: string; version: string } | undefined;

    const text = typeof payload.text === 'string' ? String(payload.text).trim() : '';
    if (text && Array.from(text).length <= 1000) {
      input = text;
      contentKey = await textKey(text);
    } else if (typeof payload.path === 'string' && payload.path.length <= 240 && payload.path.startsWith(`${owner}/`)) {
      const { data: upload } = await admin.from('media_upload_reservations')
        .select('bucket_id,path,media_kind,expected_bytes,status,expires_at')
        .eq('owner_id', owner).eq('path', payload.path).eq('status', 'reserved')
        .gt('expires_at', new Date().toISOString()).maybeSingle();
      if (!upload || !['jello-photos', 'avatars', 'chat-media'].includes(upload.bucket_id))
        return json({ error: 'Upload unavailable' }, 404);
      const storage = admin.storage.from(upload.bucket_id);
      const { data: before } = await storage.info(upload.path);
      if (!before?.version || !before.size || before.size > upload.expected_bytes || before.size > 10_485_760)
        return json({ error: 'Upload unavailable' }, 404);
      reservation = { bucket_id: upload.bucket_id, path: upload.path, version: before.version };
      contentKey = `media:${upload.bucket_id}:${upload.path}:${before.version}`;

      const { data: file, error: downloadError } = await storage.download(upload.path, {}, { cache: 'no-store' });
      if (downloadError || !file || file.size !== before.size) throw new Error('Upload unavailable');
      if (!await hasConsent()) return consentRequired();
      if (upload.media_kind === 'audio') {
        const form = new FormData();
        form.set('model', 'gpt-4o-mini-transcribe');
        form.set('file', new File([file], 'message.m4a', { type: 'audio/mp4' }));
        const transcription = await openAI(requestFetch, 'audio/transcriptions', providerKey, form);
        if (typeof transcription.text !== 'string') throw new Error('Safety transcript unavailable');
        input = transcription.text.trim();
        if (!input) return json({ error: 'Voice message could not be checked' }, 422);
        if (!await hasConsent()) return consentRequired();
      } else {
        if (!['image', 'avatar', 'moment'].includes(upload.media_kind))
          return json({ error: 'Unsupported media' }, 422);
        const dataUrl = await jpegDataUrl(file);
        if (!dataUrl) return json({ error: 'Unsupported image' }, 422);
        input = [{ type: 'image_url', image_url: { url: dataUrl } }];
      }
    } else {
      return json({ error: 'Invalid content' }, 400);
    }

    const result = await openAI(requestFetch, 'moderations', providerKey, { model: 'omni-moderation-latest', input });
    const flagged = result.results?.[0]?.flagged;
    if (typeof flagged !== 'boolean') throw new Error('Safety decision unavailable');
    if (flagged) return json({ error: 'This content could not be sent under Jello’s safety rules' }, 422);
    if (reservation) {
      const { data: checked } = await admin.storage.from(reservation.bucket_id).info(reservation.path);
      if (!checked || checked.version !== reservation.version) return json({ error: 'Upload changed' }, 409);
    }
    if (!await hasConsent()) return consentRequired();
    const { error: saveError } = await admin.from('content_moderation_approvals').upsert({
      owner_id: owner, content_key: contentKey,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    if (saveError) throw new Error('Safety decision could not be saved');
    return json({ approved: true });
  } catch {
    return json({ error: 'Safety check unavailable. Try again.' }, 503);
  }
}
