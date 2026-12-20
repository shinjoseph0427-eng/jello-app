import { handleModeration } from './handler.ts';
import assert from 'node:assert/strict';

const owner = '62b51a5b-2f7e-4f22-8cf2-0a1010000001';
const path = `${owner}/fixture.jpg`;
const jpeg = new Uint8Array([255, 216, 255, 0, 255, 217]);
const keys = new Map([
  ['SUPABASE_URL', 'https://review.local'],
  ['SUPABASE_SERVICE_ROLE_KEY', 'fake-service-key'],
  ['CONTENT_MODERATION_OPENAI_API_KEY', 'fake-provider-key'],
]);

function run(input: object, options: {
  flagged?: boolean;
  outage?: boolean;
  rateLimited?: boolean;
  versionChanged?: boolean;
  audio?: boolean;
  demo?: boolean;
  production?: boolean;
  missingConsent?: boolean;
  revokedAfterCheck?: number;
  providerKeyMissing?: boolean;
} = {}) {
  let reads = 0;
  let consentChecks = 0;
  const providerRequests: { route: string; body: unknown }[] = [];
  const receipts: Record<string, unknown>[] = [];
  const request = new Request('https://review.local/moderate', {
    method: 'POST',
    headers: { authorization: 'Bearer fake-user-token', 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const optionsForRequest = init as { method?: string; body?: BodyInit } | undefined;
    if (url.host === 'api.openai.com') {
      const rawBody = optionsForRequest?.body;
      const body = rawBody instanceof FormData ? rawBody : JSON.parse(String(rawBody));
      providerRequests.push({ route: url.pathname, body });
      if (options.outage) return new Response(null, { status: 503 });
      return url.pathname.endsWith('/transcriptions')
        ? Response.json({ text: 'Synthetic voice fixture' })
        : Response.json({ results: [{ flagged: Boolean(options.flagged) }] });
    }
    if (url.pathname === '/auth/v1/user') return Response.json({
      id: owner, email: 'review@example.invalid', app_metadata: { review_demo: options.demo ?? true },
    });
    if (url.pathname.endsWith('/content_moderation_settings')) {
      return Response.json({ enabled: options.production ?? false, review_only: !options.production });
    }
    if (url.pathname.endsWith('/content_moderation_consents')) {
      assert.equal(url.searchParams.get('owner_id'), `eq.${owner}`);
      assert.equal(url.searchParams.get('policy_version'), 'eq.1');
      consentChecks += 1;
      const revoked = options.revokedAfterCheck !== undefined && consentChecks > options.revokedAfterCheck;
      return Response.json(options.missingConsent || revoked ? [] : [{ policy_version: 1 }]);
    }
    if (url.pathname.endsWith('/reserve_moderation_budget')) return Response.json(!options.rateLimited);
    if (url.pathname.endsWith('/media_upload_reservations')) return Response.json([{
      path, bucket_id: options.audio ? 'chat-media' : 'jello-photos',
      media_kind: options.audio ? 'audio' : 'moment', expected_bytes: jpeg.length, status: 'reserved',
    }]);
    if (url.pathname.includes('/object/info/')) {
      reads += 1;
      return Response.json({ version: reads > 1 && options.versionChanged ? 'v2' : 'v1', size: jpeg.length });
    }
    if (url.pathname.includes('/object/') && optionsForRequest?.method === 'GET') return new Response(jpeg);
    if (url.pathname.endsWith('/content_moderation_approvals')) {
      receipts.push(JSON.parse(String(optionsForRequest?.body)));
      return new Response(null, { status: 201 });
    }
    throw new Error(`Unexpected fixture route: ${url.pathname}`);
  };
  const response = handleModeration(request, mockFetch, (name) =>
    options.providerKeyMissing && name === 'CONTENT_MODERATION_OPENAI_API_KEY' ? undefined : keys.get(name));
  return { response, providerRequests, receipts };
}

Deno.test('approved text stores an owner-scoped SHA-256 receipt', async () => {
  const test = run({ text: '  synthetic fixture  ' });
  assert.equal((await test.response).status, 200);
  assert.match(String(test.receipts[0]?.content_key), /^text:[0-9a-f]{64}$/);
  assert.equal(test.receipts[0]?.owner_id, owner);
  assert.equal(JSON.stringify(test.receipts).includes('synthetic fixture'), false);
});

Deno.test('flagged text and provider failure produce no receipt', async () => {
  for (const [options, status] of [[{ flagged: true }, 422], [{ outage: true }, 503]] as const) {
    const test = run({ text: 'Synthetic decision fixture' }, options);
    assert.equal((await test.response).status, status);
    assert.equal(test.receipts.length, 0);
  }
});

Deno.test('disabled users, missing credentials and rate limits never call the provider', async () => {
  for (const [options, status] of [
    [{ demo: false }, 503], [{ providerKeyMissing: true }, 503], [{ rateLimited: true }, 429],
  ] as const) {
    const test = run({ text: 'Synthetic gated fixture' }, options);
    assert.equal((await test.response).status, status);
    assert.equal(test.providerRequests.length, 0);
  }
});

Deno.test('consent is required for both regular users and review accounts', async () => {
  for (const settings of [{ demo: true }, { demo: false, production: true }]) {
    const test = run({ path }, { ...settings, missingConsent: true });
    const response = await test.response;
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, 'consent_required');
    assert.equal(test.providerRequests.length, 0);
    assert.equal(test.receipts.length, 0);
  }
});

Deno.test('revoked consent stops the next outbound request already being prepared', async () => {
  const photo = run({ path }, { revokedAfterCheck: 1 });
  assert.equal((await photo.response).status, 403);
  assert.equal(photo.providerRequests.length, 0);
  const voice = run({ path }, { audio: true, revokedAfterCheck: 2 });
  assert.equal((await voice.response).status, 403);
  assert.deepEqual(voice.providerRequests.map((request) => request.route), ['/v1/audio/transcriptions']);
  assert.equal(voice.receipts.length, 0);
});

Deno.test('photo check uses inline JPEG bytes and binds approval to the upload version', async () => {
  const test = run({ path });
  assert.equal((await test.response).status, 200);
  assert.match(JSON.stringify(test.providerRequests[0]?.body), /data:image\/jpeg;base64,/);
  assert.equal(JSON.stringify(test.providerRequests).includes(path), false);
  assert.equal(test.receipts[0]?.content_key, `media:jello-photos:${path}:v1`);
});

Deno.test('photo replacement after analysis blocks the receipt', async () => {
  const test = run({ path }, { versionChanged: true });
  assert.equal((await test.response).status, 409);
  assert.equal(test.receipts.length, 0);
});

Deno.test('voice transcript is classified and stays out of the receipt', async () => {
  const test = run({ path }, { audio: true });
  assert.equal((await test.response).status, 200);
  assert.deepEqual(test.providerRequests.map((x) => x.route), ['/v1/audio/transcriptions', '/v1/moderations']);
  assert.equal(JSON.stringify(test.receipts).includes('Synthetic voice fixture'), false);
});
