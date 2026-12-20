# Test results

## 2026-11-17

| Scope | Result | Notes |
|---|---|---|
| TypeScript | PASS | `tsc --noEmit` |
| Expo ESLint | PASS | One array-style warning was corrected |
| iOS bundle export | PASS | SDK 57 bundle, 1,955 modules |
| Expo Doctor | WARN | 20/21 checks; 13 compatible SDK 57 patch updates available |
| Production migration | PASS | `20261117001600_refine_notification_copy_and_routes.sql` applied with `--linked` |
| Remote DB lint | PASS | No schema errors |
| Physical-device UX/performance | NOT RUN | Requires current dev build and two authorized accounts |

Date: 2026-11-02 · Windows · Supabase production project

| Scope | Command | Result | Level |
|---|---|---|---|
| TypeScript + ESLint | `npm run validate` | PASS | local |
| Migration | `supabase db push --remote --yes` | PASS; `20261102000400` applied | remote |
| DB lint | `supabase db lint --remote --level warning` | PASS; no schema errors | remote |
| iOS bundle | `npx expo export --platform ios --output-dir .expo-export-check --clear` | PASS | local |
| Upload reliability migration | `supabase db push --remote --yes` | PASS; `20261102000500` applied | remote |
| Upload reliability DB lint | `supabase db lint --remote --level warning` | PASS; no schema errors | remote |
| Optimized iOS bundle | iOS export after compression/retry changes | PASS | local |
| Transfer latency/bytes | physical device dev telemetry | SKIPPED; device run required | device |
| Username onboarding | device flow | SKIPPED; build predates change | device |
| Two-account core loop | device flow | SKIPPED; second session required | device |
| Google sign-in | device flow | SKIPPED; not yet recorded | device |

No automated RPC/RLS regression suite exists yet.
