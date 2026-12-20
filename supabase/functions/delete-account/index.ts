import { createClient } from 'npm:@supabase/supabase-js@2';
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from 'npm:jose@6';
import { purgeQueuedMedia } from '../_shared/purge-media.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const appleClientId = 'app.jello.twosides';
const appleTeamId = 'V3GLK46D7Z';
const appleKeys = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));

async function appleClientSecret() {
  const keyId = Deno.env.get('APPLE_KEY_ID');
  const privateKeyBase64 = Deno.env.get('APPLE_PRIVATE_KEY_BASE64');
  const privateKey = privateKeyBase64
    ? new TextDecoder().decode(Uint8Array.from(atob(privateKeyBase64), (character) => character.charCodeAt(0)))
    : Deno.env.get('APPLE_PRIVATE_KEY')?.replace(/\\n/g, '\n');
  if (!keyId || !privateKey) throw new Error('Apple account deletion is not configured.');
  const key = await importPKCS8(privateKey, 'ES256');
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: keyId })
    .setIssuer(appleTeamId)
    .setSubject(appleClientId)
    .setAudience('https://appleid.apple.com')
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(key);
}

async function revokeAppleAuthorization(code: string, expectedSubject: string) {
  const clientSecret = await appleClientSecret();
  const tokenResponse = await fetch('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: appleClientId, client_secret: clientSecret, code, grant_type: 'authorization_code' }),
    signal: AbortSignal.timeout(10_000),
  });
  const tokenPayload = await tokenResponse.json() as { refresh_token?: string; access_token?: string; id_token?: string; error?: string };
  const token = tokenPayload.refresh_token ?? tokenPayload.access_token;
  if (!tokenResponse.ok || !token) throw new Error(`Apple authorization could not be verified${tokenPayload.error ? `: ${tokenPayload.error}` : '.'}`);
  if (!tokenPayload.id_token) throw new Error('Apple did not verify the account identity.');
  await jwtVerify(tokenPayload.id_token, appleKeys, {
    issuer: 'https://appleid.apple.com', audience: appleClientId, subject: expectedSubject,
  });

  const revokeResponse = await fetch('https://appleid.apple.com/auth/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: appleClientId, client_secret: clientSecret, token, token_type_hint: tokenPayload.refresh_token ? 'refresh_token' : 'access_token' }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!revokeResponse.ok) throw new Error('Apple authorization could not be revoked.');
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });
  const authorization = request.headers.get('Authorization');
  if (!authorization) return new Response('Unauthorized', { status: 401, headers: cors });

  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !serviceKey) return Response.json({ error: 'Account deletion unavailable' }, { status: 503, headers: cors });
  const caller = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data, error: authError } = await caller.auth.getUser();
  if (authError || !data.user) return new Response('Unauthorized', { status: 401, headers: cors });

  try {
    const body = await request.json().catch(() => null) as { confirmation?: string; appleAuthorizationCode?: string } | null;
    // Installed builds already confirm in the UI but did not include the new field.
    if (!body || (body.confirmation !== undefined && body.confirmation !== 'DELETE')) {
      return Response.json({ error: 'Deletion confirmation is required.' }, { status: 400, headers: cors });
    }
    const providers = (data.user.app_metadata.providers ?? [data.user.app_metadata.provider]) as string[];
    let appleRevocationPending = false;
    if (providers.includes('apple')) {
      const identity = data.user.identities?.find((item) => item.provider === 'apple');
      const subject = identity?.identity_data?.sub;
      appleRevocationPending = true;
      if (typeof subject === 'string' && typeof body.appleAuthorizationCode === 'string') {
        try {
          await revokeAppleAuthorization(body.appleAuthorizationCode, subject);
          appleRevocationPending = false;
        } catch {
          console.warn('Apple account deletion needs manual revocation.');
        }
      }
    }
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const accountId = data.user.id;
    const { error } = await admin.rpc('delete_account_and_queue_media', { account_id: accountId });
    if (error) throw error;
    try {
      await purgeQueuedMedia(admin, accountId);
    } catch {
      console.warn('Account media cleanup is queued for retry.');
    }
    return Response.json({ deleted: true, appleRevocationPending }, { headers: cors });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Account deletion failed.' }, { status: 400, headers: cors });
  }
});
