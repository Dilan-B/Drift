# Drift

Expo / React Native productivity app. You earn screen-time by completing tasks; a Screen Time shield blocks chosen apps until you've earned time.

## Stack
- Expo SDK + React Native (JS/JSX, not TS). Entry: `App.js` → `Drift.jsx` (main shell, ~4k lines).
- Supabase: auth, Postgres (RLS), Edge Functions (Deno/TS) in `supabase/functions/*`, admin SQL in `supabase/admin/*`.
- Subscriptions are **RevenueCat / Apple IAP**, not Stripe. Stripe was removed in
  `9c50526` (2026-06-18); only a vestigial `profiles.stripe_customer_id` remains.
  The `revenuecat-webhook` edge function is the sole writer of
  `profiles.sub_active` / `sub_expires`, which a trigger protects from everyone else.
- Entitlement has ONE definition: `public.is_pro(uuid)` → `has_own_entitlement(uuid)`
  (`supabase/admin/schema_v9_payments.sql`). It ORs a live subscription, a
  `pro_overrides` grant (manual or redeemed cohort code), a beta unlock, and a
  child's seat under a paying parent. Add new entitlement sources there, never by
  hand-rolling the OR in an edge function — that is how they drifted apart before.
- Personal accounts are **free with no limits** until pricing returns (after
  2027-01-30): `proAccess` in `Drift.jsx` is true for everyone but parents.
  Family (parent accounts) is still a hard paywall. The old free tier survives
  only on the server: `verify-task` allows `app_config.free_daily_tasks` a day
  while `app_config.enforce_pro_gating` is `'true'`. It has been `'false'` since
  2026-12-24 and must stay off while the app is free, or a second task of the
  day can't be proven. The native pick cap (`DRIFT_FREE_BLOCK_LIMIT`) is kept for later.
- **Daily loop** (`dayPlanRules.js`, `useDailyLoop.js`, `TaskSession.jsx`): apps
  lock at 4am until 2 tasks are added (+30 min); start a task (record yourself; or
  a plain timer when you can't film), prove it, then trade banked work for 15 or 30 minutes.
- `whatsNew.js` shows existing personal accounts the update tour once, until
  2027-01-30. `retired.js` stops reminders and geofences left by cut features.
- **Loyalty pricing** (`loyaltyPricing.js`, `schema_v22`): monthly Pro drops 50¢
  every 2 months of unbroken paid subscription, $4.99 → $2.99; unsubscribing or
  lapsing resets it. Apple won't let an app change one subscriber's price, so
  each step is a promotional offer (`loyalty_449` … `loyalty_299` on
  `com.drift.pro.month`) the user confirms once. The webhook owns the clock
  (`profiles.sub_paid_since`, guarded). Off until `app_config.loyalty_pricing`
  is `'true'` AND the offers exist in App Store Connect. The app no longer
  redeems these steps (personal subscriptions were cut in the relaunch).
- OpenAI calls are server-only (never in the client bundle).
- iOS Screen Time (Family Controls / ManagedSettings) via native `screenTime.js` bridge — only works in a dev/standalone build, not Expo Go.

## Conventions
- Secrets live in Supabase secrets or a gitignored `.env` (`EXPO_PUBLIC_*` only for non-sensitive keys). Never hardcode keys; never log tokens/bodies/PII.
- All AI + subscription gating is enforced server-side in edge functions. Client checks are UX-only.
- Data persistence is soft-delete only; never hard-delete user rows. The one
  exception is erasure (account deletion, COPPA child deletion, retention purge):
  `erase_account()` / `purge_expired_data()` (`schema_v23`) set
  `drift.erasure = 'on'` for their transaction, which `prevent_hard_delete()`
  honours. Route any new erasure path through those functions.
- Strings are translated with English-as-key `tr("Text {{name}}", {name})`
  (`i18n/`). After adding or changing a `tr()` string, run
  `node tools/i18n/scan.js`, add the translations to `i18n/src/<code>.tsv`
  (numbers come from `i18n/src/_source.tsv`), then `node tools/i18n/build.js`
  (`--check` validates placeholders). It also emits the push texts, the Swift
  extension tables and the InfoPlist.strings. A string at module scope must be
  a getter, or it freezes in the language loaded first.
- SQL changes live in two places. `supabase/admin/schema_v*.sql` is the annotated
  reference (safe to re-run, explains *why*); `supabase/migrations/*.sql` is the
  applied artifact, minus the trailing verification SELECTs. Apply with
  `supabase db push --linked`. On the Mac, install the CLI with
  `brew install supabase/tap/supabase` and call it as plain `supabase` (run
  `supabase link` once per machine). On the old Windows box, invoke it by absolute
  path (`C:\Users\dilan\AppData\Roaming\npm\supabase.cmd`): a bare `supabase`
  there resolves to the repo-root `supabase.js` via PATHEXT and gets executed by
  Windows Script Host.
- Verify a migration against the live schema afterwards rather than trusting the
  push output. schema_v7 was reported as run and had not applied; a PostgREST
  probe (`?select=<col>&limit=0`, 42703 = missing column) is what caught it.

## Local dev (Mac)
Primary dev machine is a Mac (Apple Silicon) as of 2026-09-17. Toolchain: Xcode 27
(iOS 27 simulators), Homebrew at `/opt/homebrew`, Node + CocoaPods + Watchman from
brew. Setup from a fresh clone: `npm install --legacy-peer-deps`, then
`cd ios && pod install`, and copy `.env.example` → `.env`.

**`npx expo run:ios` does not work with Xcode 27.** It fails with "Can't
determine id of Simulator app" because Xcode 27 ships no `Simulator.app` and
Expo CLI looks it up by name. Build with xcodebuild instead:

```
npx expo start --dev-client          # Metro; don't set CI=1 or live reload is off
cd ios && xcodebuild -workspace Drift.xcworkspace -scheme Drift \
  -configuration Debug -destination 'id=<simulator udid>' \
  -derivedDataPath build/dd build   # build/ is gitignored
```

Install `ios/build/dd/Build/Products/Debug-iphonesimulator/Drift ScreenTime.app`
(`xcrun simctl install booted <path>`), launch it, and tap the `localhost:8081`
server in the dev-client launcher. `xcrun simctl list devices available` gives
the UDIDs. Rebuild natively only after native code / pod changes; JS changes
hot-reload.

The simulator cannot exercise Screen Time: shields, the FamilyActivityPicker and
the DriftMonitor extension need a real iPhone (open `ios/Drift.xcworkspace`, not
the `.xcodeproj`). See `RIAAN_XCODE_TESTING.md` for the on-device test plan.

## AI model / cost
OpenAI calls live in two edge functions only: `evaluate-task` (text) and
`verify-task` (describes the photo or video without knowing the task, then asks one
question: is it relevant? Relevant proof passes, and doubt is a pass; don't add
stricter rules back). The model is **not hardcoded** — set it as a secret, no deploy needed:

```
supabase secrets set OPENAI_MODEL=gpt-5.6-luna
supabase secrets set OPENAI_MODEL_TEXT=<cheaper text-only model>   # optional
```

- `OPENAI_MODEL` — used for the proof check. **Must be vision-capable**; a
  text-only model here breaks photo verification.
- `OPENAI_MODEL_TEXT` — used for the text-only calls. Falls back to
  `OPENAI_MODEL` when unset.

With neither secret set, both use `DEFAULT_MODEL` in
`supabase/functions/_shared/openai.ts`, currently `gpt-5.6-luna` (vision-capable,
$0.20/$1.20 per 1M tokens in/out). It replaced `gpt-4.1-nano`, which OpenAI shut
down on 2026-10-23. Every call then failed with 404 `model_not_found`, which
verify-task showed users as "Couldn't read that image".

`gpt-5.6-luna` is a reasoning model, and those take a different request shape:
`max_completion_tokens` instead of `max_tokens`, no custom `temperature`, and
`reasoning_effort`, which otherwise spends the small output budget thinking
and returns an empty reply. Build request bodies with `chatBody()` from that
file, never by hand. It picks the shape from the model name, so either family
works from the secret alone. Verify current prices before switching, because
they change.

## Health monitor
`supabase/functions/health-check` runs hourly from pg_cron (`drift_health_check`,
`schema_v24`) and emails `ALERT_EMAIL` (secret; driftappcontact@gmail.com) via
Resend when: verify-task errors outnumber verdicts over 3h; a real test call to
the configured OpenAI models fails (every 6h); or OpenAI's deprecations page
lists a model we use (daily). Mondays ~9am ET it sends a summary — if that
stops arriving, the monitor itself is down. State lives in
`public.ops_alert_state`. Add any new hardcoded OpenAI model to `EXTRA_WATCH`.
Manual run (SQL editor): `select net.http_post(url := '<project>/functions/v1/health-check',
headers := jsonb_build_object('Content-Type','application/json','x-health-secret',
public.health_check_secret()), body := '{"test":true,"force":true}'::jsonb);`

## Changelog
`Drift-changelog.xlsx` (repo root) is the running log of shipped work — one row
per user-meaningful change, with root causes for bug fixes. Generated by
`tools/build-changelog.py`; edit the `ROWS` list there and rerun, never edit the
.xlsx by hand (it gets overwritten).

**Update it as part of every version bump / App Store submission**, in the same
commit as the bump. That is the natural boundary for a release log, and it keeps
this binary file from churning on every push. Also update on request.

Do NOT move it into `docs/` — that folder is served publicly via GitHub Pages
(https://dilan-b.github.io/Drift/), and this log names bugs and unverified work.

## Releases
**Bump the version in THREE places or the app bricks itself.** `app.json`,
`package.json`, and Xcode's `MARKETING_VERSION` are independent values and
nothing keeps them in sync. The force-update gate in `Drift.jsx` reads
`Constants.expoConfig.version` — which comes from `app.json`, *not* the native
build — and compares it to the version live on the App Store. If `app.json`
is behind, every install (TestFlight included) decides it is outdated and
blocks behind `ForceUpdateModal`, which has no dismiss. This shipped once and
locked the whole team out; see the 2026-07-29 rows in the changelog.

Escape hatch if it happens again: seven taps on the door in the update
screen reveals a dev override (visible outright under `__DEV__`). The grant is
keyed to the version it was issued for, so it self-clears on the next update.

The marketing version moves only on a real release. The **build number is
assigned by Xcode Cloud**, which overrides `CURRENT_PROJECT_VERSION` at archive
time: 1.1.7 shipped as build 172 while the project still said 124. The value in
the project only matters for a local archive, so don't treat it as the number
that ships — check TestFlight for which build contains which commit, and pick
the build to submit there.

**Do not hardcode versions in `ios/Drift/Info.plist`.** It must keep
`CFBundleShortVersionString = $(MARKETING_VERSION)` and
`CFBundleVersion = $(CURRENT_PROJECT_VERSION)`. Info.plist *overrides* the build
settings, so a literal value there silently wins over both the Xcode project and
Xcode Cloud's auto-incremented build number.

This caused a long run of "Preparing build for App Store Connect failed"
(builds 56, 60, 63, 64, 67, 89). `CFBundleVersion` was pinned to `2`, so every
upload was the same version+build pair and App Store Connect rejected it as a
duplicate — meaning each marketing version could be uploaded exactly ONCE, and
bumping the version only ever "fixed" it by minting a fresh pair. The three
extensions never hit this because their Info.plists don't declare these keys.

## Key files
- `Drift.jsx` — app shell, screen-time timer, modals, tab nav
- `useSubscription.js` — entitlement state (server is source of truth)
- Tabs: Today, Friends (`Feed.jsx` + `Friends.jsx`), Profile (`ProfileScreen.jsx`).
  The top of Friends is see-through onto `Sky.jsx`; everything under its hills must paint `paper.warm`.
- `posts.js`, `Feed.jsx`, `Timelapse.jsx`, `functions/posts` — timelapses posted to friends. Only the
  edge function writes `posts` (it screens first). Reports arrive by health-check email; close one with
  `select moderate_report('<id>', <take it down?>)`, within 24 hours.
- `Comments.jsx` — likes and comments on posts (`schema_v32`). Likes are written by the client under RLS;
  comments only by `functions/posts`, which screens the words. Reports: `moderate_comment('<id>', <take it down?>)`.
- Profile totals (longest session, lifetime hours) come from `my_work_stats()`. `tasks.minutes` is the plan;
  `tasks.worked_minutes` is what was really worked, set once by `log_work()` after proof.
- `usePact.js`, `Pact.jsx`, `functions/pacts` — pacts: two friends stay locked until both prove a task.
  `held` feeds `useDailyLoop`, the only thing that decides whether apps are locked. A side is done when
  verify-task stamps `tasks.verified_at` (trigger in `schema_v31`), so nothing a client sends counts.
  A phone in the background can't be unlocked remotely; the push asks the person to open Drift.
- `TutorialOverlay.jsx`, `DoorScene.jsx` — tutorial, update tour, hold-to-open door
- `Tip.jsx` — one-time popups (`useTip`), plus the bottom `Sheet` and `Button`. Explanations go
  here, shown once; no standing help text on everyday screens. Nothing in the app bounces.
- `Opening.jsx` — launch animation (the logo's D becomes a window you pass through), mounted by
  `App.js` above everything. The launch screen, the React root (`AppDelegate.swift`) and `GREEN`
  must stay the same colour. A screen that isn't ready calls `useHoldOpening()`; entrances wait
  for `useArrived()`; `drawVeil()` covers a change of screen, such as sign-up into the app.
- `Arrival.jsx` — the way from the tour's door into the app, one shared value (`arrive`, 1 = normal).
- `steady.js` — `memo` for components with inline callbacks. Use it (or `memo`) for anything drawn on
  the everyday screens: `Drift.jsx` re-renders often. Animate transforms and opacity only, and stop
  endless animations when they're covered.
- `Motion.jsx`, `Sky.jsx`, `Land.jsx` — the visual language (sky, sun, hills, path,
  door); reuse these. No rockets: Riaan vetoed that theme on 2026-12-24.
- `blockedApps.js` / `screenTime.js` — app-blocking bridge
- `Anim.jsx` — animation toolkit (origin-grow panels, Pop, etc.)
- `supabase/admin/schema_v*.sql` — run in order in the SQL editor

## ECC
Global security guardrails load from `~/.claude/rules/`. Skills are available on demand.
