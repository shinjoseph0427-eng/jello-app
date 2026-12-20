# Jello release readiness

## App Store preflight · 2026-11-27

Use this section for the submission decision. Earlier entries record historical work. The inspected local artifact is version 1.0.0 build 22, bundle ID `app.jello.twosides`, SDK iOS 26.5, minimum iOS 16.4. Confirm the build selected in App Store Connect and repeat artifact and device checks if it differs.

| Priority | Status | Work and acceptance evidence |
|---|---|---|
| P0 | Partial | **Reviewer access · 2.1.** Email/password login is implemented. Provision a confirmed demo identity with a strong unique password, a pre-connected sample friend, sample moments and actionable review notes. Verify on a clean device and store credentials only in App Store Connect. |
| P0 | Partial | **UGC safety · 1.2.** Moment and DM report controls, blocking, a public support address and an operator workflow exist. Implement or validate objectionable-content filtering, profile reporting, staffed review, removal and repeat-offender handling. Confirm with two accounts and a report processed by an operator. |
| P0 | Open | **Account deletion · 5.1.1(v).** In-app deletion exists and the production function is active. Apple credential secret names are configured. Verify on disposable Apple and Google accounts, including Apple token revocation, sign-out, removal of stored media/messages, and inability to access deleted content. Check actual retention and backups against the policy. |
| P0 | Open | **Sign-in · 2.1, 4.8.** Production Supabase is ACTIVE_HEALTHY and previously returned both providers enabled. On the exact TestFlight candidate, verify fresh Apple login including Hide My Email, Google browser callback, email OTP, cancellation, sign-out and session restoration after relaunch. |
| P0 | Open | **Privacy disclosures · 5.1.1.** Website and in-app policy now name DM text, chat photos and voice recordings. Confirm actual retention periods, deletion exceptions, public consent revocation, processor protections and release territories with the operator. Match App Store Connect answers to actual production collection and SDK behavior. |
| P0 | Open | **Core device run · 2.1.** Two testers do invite, onboarding, friend acceptance, private capture and reply, reveal, Discover mutual consent and revocation, text/photo/voice chat, push and widget. Record pass/fail against the exact build; check denied camera/mic/photos/contacts/notification permissions and offline retry. Safari must show the invite fallback without the app and Messages must open the app with it installed. |
| P0 | Open | **App Store Connect.** Verify selected build, processing warnings, current age-rating questions (UGC and messaging), privacy labels, review contact, export compliance, agreements, availability, and manual release. Confirm the listing’s promises and website URLs against the chosen binary. Complete trader status for EU distribution if applicable. |
| P1 | Open | **Store assets · 2.3.** Upload current iPhone screenshots at Apple-accepted sizes with sample data. Show capture, paired reveal, privacy controls and widget. Verify English/Korean listing copy and actual app localization. |
| P1 | Open | **Release website.** Home, policy, terms, support, invite and AASA respond over HTTPS. Test email links with a configured mail client, support inbox receipt with an authorized sender, mobile Safari and desktop keyboard navigation. Replace prelaunch CTA/status with the live App Store link after release. |
| P1 | Partial | **Binary privacy and capabilities.** Build 22 contains a root privacy manifest and bundled SDK manifests; the root declares no tracking and three required-reason categories. Check merged archive manifest against dependency versions, approved API reasons, SDK signatures where applicable, and Apple's processing output. Recheck production APNs, App Group and both associated domains on the selected build. |

### Moderation operator workflow

Assign a named operator and backup to monitor the Supabase reports queue and support mailbox. Confirm response timing before launch. Open the oldest report, mark it `reviewing`, inspect only the relevant content and apply the published rules. Record the reason and outcome in a restricted operator log and mark the report `resolved` or `dismissed`. Confirm both tester sessions reflect the action. Reported DMs reference the live message, so the content may become unavailable after unsend or deletion.

```sql
select id, created_at, reason, status, moment_id, direct_message_id, reported_user_id
from public.reports
where status in ('open', 'reviewing')
order by created_at
limit 50;
```

Build 22 predates DM reporting and password login. Verify both on a new iOS candidate.

### Greenlight v0.2.0 results

- Ran the upstream open-source CLI locally. The first workspace-wide scan included generated JavaScript and old unpacked builds. Rescanned an isolated copy of current source/config with the build 22 IPA. The tracking findings disappeared. No tracking or ATT issue was reproduced by the isolated scan.
- The isolated scan returned **2 critical, 23 warnings**. Both critical findings concern the scanner's source-only manifest check. The actual build 22 contains a root manifest covering User Defaults (`CA92.1`), file timestamps (`C617.1`) and system boot time (`35F9.1`). Verify this file and the reasons again in the final candidate.
- Of the 23 warnings, 19 flag frameworks whose own directories lack a manifest, including React/Hermes, SDWebImage, ZXing and several Expo modules. Check equivalent resource bundles, applicable SDKs on Apple's list, and the candidate's App Store Connect processing warnings before clearing this item. The flags do not establish that all 19 SDKs violate an Apple requirement.
- The other four warnings concern a launch storyboard, Privacy URL, app description and a competing-platform string. Build 22 contains `SplashScreen.storyboardc`. The Privacy URL and both localized descriptions are in `store.config.json`; confirm they are saved in App Store Connect. The Android reference is an internal platform key for an icon.
- Re-run from an isolated source copy with `greenlight preflight <source-dir> --ipa <exact-uploaded-build.ipa> --exit-code`. Capture CI output and review warnings against the binary and App Store Connect. Real device verification remains open.

### App Privacy inventory to reconcile

- Account email, user ID, usernames/display names, friend relationships, profile images, photo/video content as applicable, DM photos/text, voice recordings, reports and support correspondence.
- Device push token, public-feed impressions/reactions, any persisted app interactions and operational logs. Identify which categories are linked to an account and whether each is collected for functionality, analytics or another declared purpose.
- The address book is read on-device for the invite picker. Verify production data flows before claiming Contacts is not collected. Verify no tracking or advertising SDK behavior. The IPA manifest alone does not establish the App Store privacy answers.

### Execution order

1. Resolve reviewer access, UGC workflow and privacy disclosures together before locking a candidate.
2. In one two-account TestFlight session, record sign-in, invite, core photo loop, chat, reporting, block, privacy, notifications and widget. Run destructive account deletion last on disposable accounts.
3. Use those same fixtures to generate screenshots and write App Review instructions. Put the successful build number, test date and evidence in the test record.
4. Recheck live links and metadata, scan the exact uploaded IPA, and submit only after all P0 rows are complete.

### App Store screenshot capture list

Capture the final build with two demo accounts and sample photos. Use full-resolution portrait PNGs without transparency. Apple currently requires an iPhone Dynamic Island medium-display set and accepts 1179 × 2556 or 1206 × 2622. Keep the interface visible and use captions only where they help explain what is on the screen.

| Order | Actual screen | Caption |
|---|---|---|
| 1 | Completed moment showing both photos | Two sides. One moment. |
| 2 | Camera preview with a friend selected | Send your side to a friend |
| 3 | Waiting moment and reply entry point | Their reply completes the picture |
| 4 | Completed moment privacy controls | Private by default |
| 5 | Home Screen with the Jello widget | Keep your latest moment close |
| 6 | New profile setup, optional | Make it yours |

Keep a separate QA capture of the welcome screen, keyboard open on profile setup, and the home-screen app icon. Do not use personal conversations or substitute website mockups for these app screens.

References: [Apple Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) · [Account deletion](https://developer.apple.com/go/?id=ar-ad-support) · [Screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications) · [SDK and age rating requirements](https://developer.apple.com/news/upcoming-requirements/?id=02032026a) · [Greenlight](https://github.com/RevylAI/greenlight)

## 2026-11-17 product pass

- Alerts is no longer a bottom tab; the durable notification inbox opens from Friends and keeps unread state and friend-request actions.
- Camera preview is photo-first with icon controls, native Liquid Glass where supported, and a finished fallback elsewhere.
- A capture can be sent to multiple friends as independent 1:1 moments. Recipient IDs are deduplicated and each delivery keeps its own idempotency key and retry state.
- Outbox photos are staged in the app document directory before upload so retry metadata does not rely only on the camera temporary path.
- Moment photos use stable path cache keys, memory/disk caching, bounded initial prefetch, and signed-URL reuse.
- Notification copy/routes migration `20261117001600` is deployed to the linked production project; remote DB lint reports no schema errors.
- TypeScript, Expo lint, and iOS export pass. Expo Doctor reports only 13 available SDK 57 patch updates.
- Physical-device validation is still required for multi-recipient partial failures, cold/warm image timing, iOS 26 Liquid Glass, push foreground/background/tap routing, and outbox recovery after process termination.

Updated: 2026-11-02

## Completed in repository and production services

- Expo WidgetKit target configured as `app.jello.twosides.widgets` with App Group `group.app.jello.twosides`.
- Small and medium widgets render the latest completed Two Sides moment from local App Group image copies.
- Associated Domains entitlement configured for `applinks:jello-two-sides.expo.app`.
- AASA deployed and verified with HTTP 200 and `application/json`.
- Invite fallback deployed at `https://jello-two-sides.expo.app/invite?token=...` and verified with HTTP 200.
- Privacy policy and terms deployed in English at `/privacy` and `/terms`.
- Push tickets and Expo delivery receipts are stored and checked; `DeviceNotRegistered` tokens are disabled.
- Push tokens refresh without prompting whenever a signed-in user has already granted notification permission.
- Public Moments require consent from both participants. Either participant can revoke consent.
- Discover ranking uses direct friendship, like count, and recency; blocks are excluded and public moments can be reported.
- App Store metadata is prepared in `store.config.json` for English and Korean.
- Supabase production migrations and Edge Function are deployed; database lint reports zero errors.
- TypeScript, Expo lint, Expo Doctor, iOS bundle export, and web export pass.
- Production dependency audit reports 0 critical and 0 high vulnerabilities. The remaining 14 moderate advisories are transitive Expo CLI/config tooling dependencies. Do not run `npm audit fix --force`: npm's proposed resolution downgrades or replaces the Expo SDK and would break the validated SDK 57 dependency graph. Recheck after the next compatible Expo patch release.

## Apple account actions still required

These cannot be completed without the account holder entering Apple credentials or providing an App Store Connect API key.

1. Run `npx eas-cli@latest build --platform ios --profile production`.
2. Sign in as `jiseongsin68@gmail.com` and complete 2FA.
3. Allow EAS to create the Widget extension identifier and provisioning profile.
4. Run `npx eas-cli@latest submit --platform ios --profile production --latest`.
5. If asked, create or select the App Store Connect record for bundle ID `app.jello.twosides`.
6. Save the resulting numeric App Store Connect app ID as `ascAppId` in `eas.json`.
7. Create or attach an App Store Connect API key in EAS Credentials. Then run `npx eas-cli@latest metadata:push --profile production`.

## App Store Connect information requiring owner input

- App review contact phone number and email.
- A permanent reviewer test account with sample friends and moments.
- Support inbox confirmed: `jelloapp.support@gmail.com`.
- App privacy questionnaire confirmation. Expected disclosures:
  - Contact info: email address, linked to identity, app functionality.
  - User content: photos and other user content, linked to identity, app functionality and safety.
  - Identifiers: user ID and device push token, linked to identity, app functionality.
  - Usage/diagnostics: only if production analytics or Sentry is added later; neither should be declared until actually enabled.
  - Contacts: not collected by Jello servers under the current implementation.
  - Tracking: no.
- Screenshots for 6.9-inch and 6.5-inch iPhone displays.
- Beta review notes and a working reviewer account if external TestFlight testing is enabled.
- Legal review of the privacy policy and terms before public App Store release.

## Post-TestFlight verification

1. Install from TestFlight, not an ad hoc URL.
2. Verify Apple and Google authentication.
3. Verify a Universal Link from Messages opens the invite directly.
4. Verify the same link in Safari reaches the web fallback when Jello is removed.
5. Add small and medium Jello widgets; complete a moment and confirm both refresh.
6. Test push receive, reply, receipt processing, token rotation, and notification deep links.
7. Test two-person public consent, revocation, blocking, reporting, and Discover exclusion.
8. Test account deletion on a disposable account.
