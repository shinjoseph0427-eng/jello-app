# Jello security review — 2026-11-17

## Executive summary

No critical or high-severity issue was found. The linked Supabase database has no schema-lint warnings, every local migration is applied remotely, row-level access is enforced through authenticated RPCs and storage policies, and the deployed notification function verifies JWTs. The two medium hardening findings discovered during review have now been remediated: native sessions migrate to encrypted Keychain/Keystore storage, and notification processing is scoped to the authenticated actor/recipient.

## Critical

None found.

## High

None found.

## Medium

### SEC-001 — Native auth session persisted in AsyncStorage

- Status: Resolved on 2026-11-17

- Severity: Medium
- Location: `src/lib/supabase.ts:2`, `src/lib/supabase.ts:12-15`
- Evidence: the Supabase auth adapter uses `AsyncStorage` while `persistSession` is enabled.
- Impact: refresh/access tokens can be recovered from app storage on a compromised, jailbroken, debug-backed-up, or otherwise locally accessible device.
- Fix: implemented an encrypted, chunked SecureStore adapter with one-time migration from AsyncStorage in `src/lib/secureAuthStorage.ts`.
- Mitigation: short token lifetime, refresh-token rotation, remote session revocation, and avoiding sensitive data in local app storage.
- False-positive notes: this is a local-device threat, not a remote cross-account data leak. Supabase still validates tokens server-side.

### SEC-002 — Authenticated clients can trigger global notification processing

- Status: Resolved and deployed on 2026-11-17

- Severity: Medium
- Location: `supabase/functions/send-notifications/index.ts:14-20`, `supabase/functions/send-notifications/index.ts:38-51`
- Evidence: the function verifies that a caller is authenticated, then uses the service-role client to inspect receipts and process up to 100 global outbox rows without scoping work to the caller.
- Impact: a valid low-privilege account can repeatedly trigger service-role work and outbound Expo API traffic, creating avoidable cost or denial-of-service pressure. The response does not expose message bodies, tokens, or service credentials.
- Fix: the deployed worker now sends only rows whose `actor_id` matches the authenticated caller and checks only delivery receipts whose recipient matches the caller.
- Mitigation: Supabase/edge rate limits, monitoring invocation volume, and alerting on repeated empty or high-frequency worker calls.
- False-positive notes: JWT verification is active and direct anonymous invocation is rejected. The risk is workload amplification, not privilege escalation into user data.

## Low

### SEC-003 — Build-tool dependency advisories

- Severity: Low
- Location: `package-lock.json` transitive Expo CLI/config dependencies
- Evidence: `npm audit --omit=dev` reports moderate advisories in `glob`, `minimatch`, and `node-forge` through Expo tooling.
- Impact: the reported paths primarily affect development/build tooling rather than shipped React Native runtime code.
- Fix: take compatible Expo SDK patch updates as they become available. Do not use `npm audit fix --force`; it proposes a breaking Expo SDK downgrade.
- Mitigation: reproducible installs with `package-lock.json`, trusted CI, and limited exposure of build machines to untrusted archives/inputs.
- False-positive notes: npm severity does not equal mobile runtime exploitability; the dependency path must be considered.

### SEC-004 — Push deep links accept any internal-looking path

- Severity: Low
- Location: `src/app/_layout.tsx:29`, `src/app/notifications.tsx:65`
- Evidence: notification routes are accepted when the string only starts with `/`.
- Impact: if notification route data were ever attacker-controlled through a future backend path, it could navigate users to unintended internal screens.
- Fix: allowlist supported notification destinations and required parameter formats.
- Mitigation: current notification SQL constructs fixed routes and the notification tables are not directly writable by authenticated clients.
- False-positive notes: no current path was found that lets a user inject arbitrary notification data.

## Verified controls

- Linked database lint: no schema errors or warnings.
- Local and remote migrations match through `20261117001700`.
- `send-notifications` is deployed, active, version 2, with JWT verification enabled.
- Security-definer SQL functions set an explicit `search_path` and revoke public execution before granting authenticated access.
- Private photo reads are participant-scoped; public visibility requires both participants' consent.
- Widget snapshots contain local image file URIs and display data only; Supabase keys and sessions are not copied into the widget timeline.
- Account deletion removes both sides of every shared Moment from private Storage before cascading the Auth user and related rows.
- Apple-linked account deletion reauthenticates the user and revokes Apple authorization before deleting server data; the deployed function requires `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` secrets.
- No `eval`, `new Function`, `dangerouslySetInnerHTML`, or hard-coded service-role secret was found in application source.

