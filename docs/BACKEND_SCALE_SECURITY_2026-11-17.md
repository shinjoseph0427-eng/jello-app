# Backend scale and abuse controls

## Executive summary

Jello now uses server-enforced write paths for direct messages, Moments, and media. A client cannot bypass quotas by calling the database or Storage API directly. This materially improves cost predictability and abuse resistance, but "500,000 users" is a capacity target, not a guarantee without production load tests, Supabase plan sizing, observability, and incident operations.

## Implemented controls

- Text messages: 30/minute and 500/day per sender, enforced in PostgreSQL.
- Chat media: 20 uploads/hour and 100 MiB/hour per sender.
- Moments: 20 creations/hour, 100/day, 30 photo attempts/hour, and 500 MiB/day.
- Storage: 2 GiB accounted limit per user, including pending reservations.
- Images: JPEG only, maximum 8 MiB.
- Voice messages: approved audio MIME types only, maximum 10 MiB and 5 minutes.
- Avatars: maximum 5 changes/hour and 20 MiB/hour.
- Uploads require a server-generated, 10-minute reservation bound to owner, recipient or Moment, type, size, bucket, and path.
- Direct table inserts are revoked; authenticated clients must use authorization-aware RPCs.
- Friendship and block checks happen on every send/reservation.
- Private media reads require a matching participant.
- Conversation, sender, recipient, cleanup, and reservation indexes support bounded queries.
- The maintenance worker deletes expired reserved uploads across chat, avatar, and Moment buckets in batches of 500 and prunes rate windows.

## Required production operations

1. Invoke `storage-maintenance` every 5-10 minutes using a trusted scheduler and the service-role bearer token.
2. Alert on reservation failures, rate-limit rejections, Storage growth, DB CPU, connection saturation, p95 RPC latency, and notification backlog.
3. Run staged load tests at 10k, 100k, and expected peak concurrency; size Supabase compute, connection pooling, database storage, and egress from measurements.
4. Add automated image safety scanning and user/report enforcement before enabling broad public discovery. File type and rate limits do not detect harmful content.
5. Define retention rules for direct-message media; indefinite retention makes cost grow without bound.
6. Reconcile `user_storage_usage` against Storage inventory daily so operational deletes and failed workflows cannot create accounting drift.

## Photo delivery and operating limits

- The app compresses on-device before sending. It stages one local source per send and confirms the local queue write before leaving the photo preview. Each recipient still has a separate private Moment and Storage object.
- The queue processes at most two jobs at a time. Each job stores its retry deadline across relaunches, backs off with jitter, and stops at 24 hours or on a permanent server rejection. Upload requests go to private Storage directly. Postgres finalizes the relationship-specific Moment.
- Moments, replies, and widget setup share an account-scoped memory query. A refresh keeps the previous data on screen. Storage signed URLs are reused with a bounded cache, avatars have a short timeout, and the app starts by warming the first three primary photos. iOS disk and memory caches are capped.
- The database bounds the recent Moments query to 100 rows before joining photos and profiles. Replaying a creation key returns the existing Moment without using another creation allowance.
- The push worker claims each event before contacting Expo Push, releases or retries it after the result, and stops claiming after six recorded failures. An interrupted claim is eligible to restart after 90 seconds. Track duplicate delivery separately, especially when a provider accepts a push before the worker can record its result.
- The storage worker claims up to 500 expired uploads before deleting any files. Moment retries wait while a claim is held. An interrupted cleanup can be claimed again after 30 minutes. Completed uploads stay outside this cleanup path.

Before release, verify the trusted cleanup schedule and run a two-device test on Wi-Fi, cellular, and with an interruption mid-upload. Record p50 and p95 for tap-to-local-queue, tap-to-recipient display, and cold Moments load. Track retries per upload, queue age, push failures, Storage bytes and CDN egress. Set alerts from the measured baseline and load test before increasing concurrency.

Keep the current direct upload path for small JPEGs. Re-evaluate TUS if the app adds larger media or cellular tests show costly retransmissions. Paginate by a stable cursor before extending history beyond the recent 100, and measure database and signing load before increasing the page size. Verify the project's CDN plan before relying on Smart CDN behavior in capacity estimates.

- [Meta mobile image uploads](https://engineering.fb.com/2019/01/17/developer-tools/spectrum/)
- [Supabase standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) and [Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn)
- [TanStack Query background refresh](https://tanstack.com/query/latest/docs/framework/react/guides/queries)

## Residual risks

- Compromised accounts can still use their allowed quota maliciously.
- Spam limits need tuning from production telemetry to avoid false positives.
- PostgreSQL rate windows are suitable for the current architecture, but very high burst traffic may eventually move to a dedicated rate-limit service at the edge.
- Capacity depends on message frequency, media size, retention, read patterns, and geographic distribution, not registered-user count alone.
