# Jello Rewind 2.0 — implementation report

Date: 2026-12-19. Nothing here has been committed, deployed, applied to the live database, or submitted.

## 1. Summary

Jello is now a 3-second video app. The camera records clips (tap to start, auto-stop at 3 s). Clips go to Together moments with friends, to private groups, or as replies. Daily and Weekly Rewinds are composed on the device. Widgets and onboarding animations are gone. The new onboarding is static. Navigation is Camera + Moments.

Video sharing is **switched off on the server by default**. Only accounts marked as internal testers can share clips, and only once the switch is turned on. Automated video moderation is not built, and it is a **release blocker** (section 11).

## 2. Audit findings that shaped the work

- Media pipeline was JPEG-only (bucket `jello-photos`, OpenAI image moderation). Clips needed a new bucket, verification and a separate safety gate.
- Widgets used `expo-widgets` and the App Group `group.app.jello.twosides`. Nothing else used the App Group.
- The push worker only sends notifications whose `actor_id` is the caller. Each sender's client wakes it, and the new clip and Rewind paths now do this too.
- Account deletion and storage cleanup listed buckets explicitly. `jello-clips` has been added to both.
- Contacts onboarding asked for the permission on mount. It is now opt-in from the Connect screen.

## 3. What changed, by area

| Area | Files |
|---|---|
| Camera (video only) | `src/app/(tabs)/index.tsx` |
| Clip pipeline | `src/features/clips/{media,api,outbox,together,safety}.ts`, `modules/jello-media/` |
| Together | `src/app/together/[id].tsx`, `src/components/TogetherStrip.tsx` |
| Groups | `src/components/GroupMoments.tsx`, `GroupGrid.tsx`, `src/features/groups/api.ts` |
| Rewind | `src/app/rewind/[id].tsx` |
| Playback | `src/components/ClipPlayer.tsx` |
| Settings | `src/app/settings/notifications.tsx`, `src/app/settings/privacy.tsx` |
| Onboarding | `src/app/auth/welcome.tsx`, `auth/sign-in.tsx`, `onboarding/connect.tsx` |
| Backend | `supabase/migrations/20261219004200…004400`, `supabase/functions/verify-clip/`, `_shared/purge-media.ts`, `storage-maintenance` |
| Config | `app.json` (permissions, plugins), `store.config.json` |

## 4. Widget retirement

- Removed: `expo-widgets`, the widget extension, widget settings and tips screens, widget onboarding, widget sync, and `JelloMesh.getWidgetInstallationCount`.
- **Existing installs:** after updating, iOS removes or blanks widgets whose extension no longer exists. The app cannot remove them itself. Cached widget thumbnails live in the App Group container and are deleted when the app is uninstalled. Photos on the server are untouched.
- **App Store Connect / signing:** the widget extension target (`app.jello.twosides.widgets`) and the App Group capability are no longer in the project. The next EAS build drops them. Leave the old identifiers registered in the Developer portal; deleting them gains nothing.

## 5. Onboarding

Static, with no animations: Welcome ("Life in 3 seconds.") → Sign in → Profile → Connect with friends (requests, username search, paste an invite link, share invite, create a group, optional contacts) → Notifications pre-prompt → first moment (coach marks on the camera).

## 6. Camera: 3-second clips

- Tap the shutter to record. A 48-tick ring fills over 3 s. Recording stops automatically at 3 s, or earlier on a second tap (minimum 0.6 s). There is a haptic at start and at end.
- The microphone is requested the first time someone records. If it is denied, clips record silently and a "Recording without sound" note appears.
- Preview loops with a mute toggle and Retake. Imported videos use the system trimmer (max 3 s) and are trimmed again natively.
- `JelloMedia.trimClip` converts everything to an H.264 MP4 of at most 3 s, keeping orientation and proportions (`preferredTransform`). `posterFrame` makes the JPEG still.
- Sending goes through a persistent outbox (`features/clips/outbox.ts`): upload once, then attach to every destination. Retries are safe, and a fresh upload happens if the reservation has expired.
- Split layouts and photo filters were removed from capture. Legacy Two Sides photo replies (`reply/[id]`) still work for moments created before this change.

## 7. Together and Same Moment

- Picking friends creates **one** Together moment containing all of them (up to 19). Each person has a fixed slot. The layout adapts: 1 / side by side / 1 over 2 / 2×2 / two columns. Statuses: Your turn, Waiting, Moment complete.
- **Same Moment:** a toggle in the send sheet. The server enforces a 5-minute window (30 s grace for slow uploads), a limit of 3 per hour and 6 per day, and the copy "Different places. Same moment." A countdown shows in the moment.
- "Not now" declines quietly; nobody is notified. Reactions, report and block are in the full-screen viewer.

## 8. Groups, replies, shared memories

- Group clips play in the viewer; grid tiles show the poster with a ▶ badge.
- Replying with a clip opens the camera in reply mode and notifies the original poster (`clip_reply`).
- Owners can remove their own posts. Others can be reported or blocked.
- Day covers use clip posters.

## 9. Rewind (on-device)

- **Server (`ensure_rewind`):** picks the clips once, then plays them in time order.
  - **Daily:** yesterday, at least 3 clips from at least 2 people, at most 8.
  - **Weekly:** last Monday–Sunday, at least 4 clips, at most 10 (about 30 s). Only the weekly one sends a push: "Another week, together."
- **Player:** plays clips back to back with a title card, name and weekday captions, and a closing card.
- **Save or share:** `JelloMedia.composeRewind` builds a 1080×1920 MP4 with fades and text overlays, then opens the share sheet.
- **Export consent:** clips from people who turned off "Include my clips in saved Rewinds" (Privacy and safety) are left out of exports, but still play inside the app.

## 10. Notifications and preferences

- New events: `together_invite`, `together_contribution` (at most 1 per session, recipient and hour), `same_moment`, `clip_reply`, `rewind_ready`.
- `settings/notifications` has per-category switches. When a category is off, the push is cancelled server-side but the inbox entry is kept.

## 11. Safety, privacy, moderation — RELEASE BLOCKER

- **Production video moderation does not exist yet. Do not enable unmoderated sharing for the public.**
- **Clip verification:** every clip must be verified by `verify-clip` (owner path, active reservation, MP4 header parse, duration ≤ 3.2 s, JPEG poster) before any RPC can attach it. A trigger enforces this.
- **Sharing gate:** `video_sharing_settings` (default `allow_unmoderated = false`, `testers_only = true`). Testers are marked with `auth.users.raw_app_meta_data.internal_tester = true`.
- **To enable for internal testing** (service role / SQL editor):

  ```sql
  update public.video_sharing_settings set allow_unmoderated = true;
  update auth.users set raw_app_meta_data = raw_app_meta_data || '{"internal_tester": true}' where id = '<tester uuid>';
  ```

- **Future moderation hook:** `clip_verifications.moderation_status` (`unreviewed` / `approved` / `rejected`). An `approved` clip passes the gate for everyone; a `rejected` clip is blocked. A future worker only needs to set that column. No client change is required.
- **Unchanged:** legacy photo moderation, reports, blocks and account deletion. Account deletion now also queues clip files.
- **Private storage:** the `jello-clips` bucket is private (video/mp4 and image/jpeg, 10 MB). Reads are allowed only for group members, Together participants, and the owner.
- **Privacy policy text:** the in-app version (`src/app/privacy.tsx`) is updated for clips and multi-person Together. The **hosted** policy at jellotwosides.com/privacy must be updated to match before release.

## 12. Premium

Not built. It needs your approval for a dependency (RevenueCat SDK or a StoreKit wrapper) and for creating App Store products (proposed $2.99/month and $19.99/year). Per the 3-second spec, recording stays free. Premium would cover Rewind customisation, advanced editing, monthly and yearly recaps, and higher-quality exports. Nothing in the app advertises Premium.

## 13. Backend: deploy and rollback

**Not applied, not deployed.**

- Migrations: `20261219004200_friend_nudges.sql`, `20261219004300_friend_groups.sql`, `20261219004400_together_rewind.sql`. All are additive. No existing data is changed except the notification title rewrite for future rows.
- Edge function: `verify-clip` (new). Also redeploy `storage-maintenance` and `delete-account` (shared purge list now includes `jello-clips`).

**Deploy (after approval):**

```sh
supabase db push
supabase functions deploy verify-clip storage-maintenance delete-account
```

**Rollback:**

1. Turn sharing off: `update public.video_sharing_settings set allow_unmoderated = false;`
2. Ship a client without the clip UI.

The new tables and functions are additive and can stay. Dropping them is destructive (it deletes clips and sessions), so it is not recommended.

## 14. Analytics

`src/lib/analytics.ts` is still a dev-only stub (no provider). Events:

- `clip_recorded`, `clip_imported`, `clip_shared`, `clip_reply_sent`
- `together_started`, `together_contribution_completed`, `same_moment_started`
- `rewind_generated`, `rewind_viewed`, `rewind_shared`
- `onboarding_completed`, `group_created`, plus the guide events

Props never contain media, text, tokens or personal data.

## 15. Branding and store metadata

- **Display:** home-screen name "Jello", in-app brand "jello". Headline "Life in 3 seconds.", supporting text "Capture little moments. Relive them together.", tagline "Live it. Share it. Rewind it."
- **`store.config.json`:** English and Korean title "Jello Rewind". Descriptions, keywords, promo text and release notes were rewritten for clips. All are within length limits. **Not pushed.**
- **Identifiers unchanged:** bundle ID, slug, scheme, Supabase project, Apple Sign-In, domain, support email.

## 16. Testing

**Passed:**

- `npx tsc --noEmit`
- `npm run lint` (0 problems)
- `npx expo export --platform ios`
- `expo config` check (name, bundle ID, permissions, no widget plugin)
- iOS autolinking finds `JelloMedia` and `JelloMesh`, and no `expo-widgets`

**Edge functions:**

- `deno check` passes for `verify-clip` and `storage-maintenance`.
- `deno test`: 13/13 pass (MP4 parser tests plus the existing moderation tests).
- The parser was checked against real ffmpeg files: a 3.0 s H.264 MP4, a 5 s MP4 (rejected), and a rotated MOV (portrait size reported).

**Database:**

- All 44 migrations apply in order on a local PostgreSQL 16 with stubbed `auth`/`storage` schemas.
- An end-to-end SQL smoke test passes. It covers:
  - the sharing gate (closed by default, testers only)
  - group share retry is idempotent
  - Same Moment start is idempotent, with invites
  - contribution with per-category push cancellation
  - read access (member yes, outsider no)
  - the duration limit
  - clip reply with notification, and reports
  - Daily Rewind (stable id, 3 clips)
  - export consent filtering
  - reactions, decline, owner delete
  - account deletion queues clip files
- This run found and fixed a bug in `ensure_rewind` (column/parameter ambiguity).

**Not tested:**

- The Swift module has **not been compiled**; this is Windows with no Xcode. The next EAS dev build is its first compile.
- Nothing has run on a physical device: recording, mic prompt, trim and orientation, upload, playback, Rewind export.
- The real Supabase project.
- A JS export does not prove the native build works.

**Environment note:** a Deno check with `--node-modules-dir=auto` replaced the top-level `node_modules` packages with symlinks. They were restored with `npm install` (lockfile used; `package.json` unchanged; the camera patch was re-applied).

## 17. Open decisions and release checklist

**Needs your decision or approval:**

- Apply migrations and deploy functions.
- Build a new EAS dev build (required for `JelloMedia`, the permission changes and widget removal).
- Premium SDK and products.
- Production video moderation approach (release blocker).
- Older items: Task 1 bugs, Task 4 reminders (local vs server), Task 6 Branch.io.

**Before App Store release:**

- Video moderation live.
- Hosted privacy policy updated.
- New screenshots (video camera, Together, Rewind).
- Store metadata pushed (`eas metadata:push`).
- App name "Jello Rewind" confirmed in App Store Connect.
- Device QA of the full clip flow, including front-camera mirroring, landscape imports, mic denied, offline retry, Same Moment expiry, and account deletion.
