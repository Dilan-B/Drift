"""
Regenerates Drift-changelog.xlsx — the running log of shipped work.

    python tools/build-changelog.py

WHEN TO RUN: at each version bump / App Store submission (see CLAUDE.md).
Not every commit — the .xlsx is binary, so each rewrite is a full new blob in
git history with an undiffable change.

TO UPDATE: append entries to ROWS below, newest LAST, then rerun. Pull the
raw material with:

    git log --since="<last release date>" --date=short \
        --pretty=format:"===%h|%ad|%s%n%b" --no-merges

One row per user-meaningful change, not per commit — a commit touching five
things gets five rows. Columns are:

    Date, Commit, Type, Area, Change, Details, Release, Needs

  Type    Feature | Bug Fix | UI | Infra | Security | Chore | Docs
          (a new value also needs adding to the Summary sheet's `types`
          list, or its rows go uncounted — the assert at the bottom
          catches this)
  Release the version it shipped in, or "Unreleased" while on main only
  Needs   what it takes beyond a JS reload: Native build | Edge deploy |
          SQL migration | "—"

For a BUG FIX, put the root cause in Details, not just the symptom. That is
the part worth having a year from now.

Requires openpyxl (pip install openpyxl).
"""
import os
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

# Repo root, resolved from this file so the script runs from any cwd.
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "Drift-changelog.xlsx")

# Date, Commit, Type, Area, Change, Details, Release, Needs
ROWS = [
    # ── 2026-07-07 ────────────────────────────────────────────
    ("2026-07-07", "3cbe56d", "Feature", "Onboarding", "Onboarding moved to after signup and shortened",
     "Pre-signup questionnaire was driving people away; profiling questions dropped entirely.", "1.1.2", "—"),
    ("2026-07-07", "3cbe56d", "Feature", "Screen Time", "30 minutes of screen time pre-added for new accounts",
     "Welcome bonus so a new user isn't locked out before earning anything.", "1.1.2", "—"),
    ("2026-07-07", "3cbe56d", "Bug Fix", "Auth / Sync", "Tasks and screen time disappeared after sign out then sign in",
     "In-app sign-in never called fetchTasks (only cold boot did). Added hydrateTasksFromServer on every sign-in.", "1.1.2", "—"),
    ("2026-07-07", "3cbe56d", "Infra", "Scaling", "Scale review for 100 / 1,000 / 10,000+ users",
     "Bounded task fetches (365-day window, 1,000 rows), caching and rate-limit guards to cut Supabase egress.", "1.1.2", "—"),
    ("2026-07-07", "3cbe56d", "Feature", "Auth", "Sign in with Apple", "Added to onboarding (later hidden until Apple config was done).", "1.1.2", "—"),
    ("2026-07-07", "e167393", "Feature", "Billing", "All payments removed — every feature free",
     "Paywall, upgrade links and purchase UI removed; RevenueCat code kept dormant behind a single flag for later re-enable.", "1.1.2", "—"),
    ("2026-07-07", "7bc033f", "Chore", "Auth", "Phone (SMS OTP) sign-in removed", "Reversed after finding SMS auth costs money per message.", "1.1.2", "—"),

    # ── 2026-07-10 ────────────────────────────────────────────
    ("2026-07-10", "d000ebb", "Bug Fix", "Auth", "Cold-start sign-outs from AES key generation race",
     "Encryption key was generated concurrently on launch; serialized it so cached sessions survive a cold start.", "1.1.2", "—"),
    ("2026-07-10", "ee8f346", "Feature", "Tasks", "Async task valuation — no more waiting on the AI spinner",
     "Task appears instantly with provisional credits; the real AI value patches in when the server answers.", "1.1.2", "—"),
    ("2026-07-10", "ee8f346", "Feature", "Tasks", "Non-productive credit cap",
     "Leisure/maintenance tasks capped at 1/5 of duration, enforced server-side so a stale client can't bypass it.", "1.1.2", "—"),

    # ── 2026-07-12 ────────────────────────────────────────────
    ("2026-07-12", "c13b2b6", "Bug Fix", "Auth", "Google users signed out on every cold start",
     "Email-verification check ran for OAuth users, whose cached session lacks email_confirmed_at. OAuth users are provider-verified — check skipped.", "1.1.2", "—"),
    ("2026-07-12", "c13b2b6", "Bug Fix", "Auth", "Session dropped on transient network errors",
     "getSession failures returned null and logged the user out; now the cached session is preserved.", "1.1.2", "—"),
    ("2026-07-12", "c13b2b6", "Chore", "Release", "Version bump to 1.1.2 (build 3)", "Also installed expo-apple-authentication to fix an EXConstants build error.", "1.1.2", "—"),

    # ── 2026-07-13 ────────────────────────────────────────────
    ("2026-07-13", "2f4dd14", "Feature", "Family", "Family accounts — parent / child / personal",
     "Account type chosen at signup and permanent. Parent shares a family code, assigns tasks, approves completions; child joins passwordless with name + code and earns screen time only after approval.", "1.1.3", "SQL migration"),
    ("2026-07-13", "2f4dd14", "Infra", "Backend", "Family backend: schema v13 + 5 edge functions",
     "families/family_members tables, immutable account_type trigger, cross-account RLS helpers, atomic grant_screen_time RPC; join-family, assign/approve/reject-child-task, set-child-app-policy.", "1.1.3", "SQL migration"),
    ("2026-07-13", "7c402b1", "Bug Fix", "Onboarding", "Returning devices could only ever create a personal account",
     "Devices that had onboarded opened straight on sign-in, skipping the account-type picker. 'Sign up' now routes through it.", "1.1.3", "—"),
    ("2026-07-13", "bb166ee", "Feature", "Onboarding", "Back button through the onboarding flow",
     "Auth returns to the account-type picker so a wrong pick is easy to undo.", "1.1.3", "—"),
    ("2026-07-13", "bb166ee", "Feature", "Onboarding", "Keyboard-aware auth screen",
     "Google button, terms and switch-mode link hide while typing so they stop covering the fields; Return on password submits.", "1.1.3", "—"),
    ("2026-07-13", "80722de", "Feature", "Family", "Family profile page with light/dark toggle",
     "Shared sheet from a header avatar in both shells; sign out and delete account moved here.", "1.1.3", "—"),

    # ── 2026-07-14 ────────────────────────────────────────────
    ("2026-07-14", "80722de", "Bug Fix", "UI", "Unreadable white text on green buttons in dark mode",
     "earn.deep is a LIGHT green in dark mode, so hardcoded white labels vanished. Share code / Approve / Done / +Task fixed.", "1.1.3", "—"),
    ("2026-07-14", "32c8026", "Feature", "Family", "Bottom dock with Home / History tabs",
     "History lists approved tasks with minutes and date; pull-to-refresh on both shells.", "1.1.3", "—"),
    ("2026-07-14", "32c8026", "Feature", "Family", "Live updates without refresh or restart",
     "Parent subscribes to family_members realtime so a kid appears the moment they join.", "1.1.3", "SQL migration"),
    ("2026-07-14", "32c8026", "Chore", "Family", "All emojis removed from family UI and notifications", "Also fixed onboarding rendering in a system-font fallback.", "1.1.3", "—"),
    ("2026-07-14", "879fd9f", "Bug Fix", "UI", "Dark-mode contrast on three more modals",
     "BlockedApps (DONE), AICheck (SUBMIT/CLAIM), UsernameSetup (CLAIM USERNAME) had the same invisible-white-label bug.", "1.1.3", "—"),
    ("2026-07-14", "d91fa4a", "Feature", "Family", "App access: child requests + PIN-gated app picker",
     "Child can request a specific app; parent allows/denies. PIN unlocks Apple's native picker so a parent can choose exact apps on the kid's phone.", "1.1.3", "SQL migration"),
    ("2026-07-14", "813723a", "Bug Fix", "Screen Time", "Random screen time appearing in the morning",
     "Daily reset zeroed the server balance but left the offline pending-stats record, which later wrote the stale balance back. Now cleared as part of the reset.", "1.1.3", "—"),
    ("2026-07-14", "813723a", "Bug Fix", "AI Check", "Rate limit reported as 'check your connection'",
     "Misleading error; now reports the rate limit as a rate limit.", "1.1.3", "—"),
    ("2026-07-14", "93a86cb", "Feature", "Release", "Automatic forced updates on new App Store release",
     "Queries Apple's iTunes lookup for the live version and blocks the whole app behind the update gate. Fails open; skipped in dev/Expo Go.", "1.1.3", "—"),
    ("2026-07-14", "f349c2f", "UI", "Theme", "Dark mode redesigned as its own place, not inverted light mode",
     "Real elevation steps, brighter ink, readable tertiary text, luminous accents.", "1.1.3", "—"),
    ("2026-07-14", "6cc7851", "UI", "Theme", "Full 'greenhouse at night' dark treatment",
     "Visibly green botanical ground instead of charcoal, mint glass borders, chartreuse CTAs.", "1.1.3", "—"),
    ("2026-07-14", "363511e", "UI", "Theme", "Glow and aurora treatment app-wide, both modes",
     "Every primary CTA glows; aurora pools behind hero surfaces and onboarding.", "1.1.3", "—"),
    ("2026-07-14", "14f3bf4", "Security", "Dependencies", "Patched undici (high) and js-yaml (moderate)",
     "HTTP header injection / response-queue poisoning / WebSocket DoS; quadratic-complexity DoS. Lockfile-only, non-breaking.", "1.1.3", "—"),
    ("2026-07-14", "a775c34", "Bug Fix", "Tasks", "Recurring tasks resurrected after delete and piled up as duplicates",
     "Client-only fields were stripped on every server fetch, emptying the dedup guard. Added a persisted per-day guard, field rehydration and duplicate collapsing.", "1.1.3", "—"),

    # ── 2026-07-16 ────────────────────────────────────────────
    ("2026-07-16", "1de2ad1", "Chore", "Release", "Version bump to 1.1.3", "App Store submission.", "1.1.3", "—"),
    ("2026-07-16", "a81ebf4", "Bug Fix", "Tasks", "Recurring duplicates fixed properly — in the database",
     "Three previous client-side guards had all failed; live rows showed duplicates every launch. Moved the invariant into Postgres: a partial unique index makes a duplicate insert impossible.", "1.1.4", "SQL migration"),
    ("2026-07-16", "893a465", "UI", "Shield", "Quiet-paper blocked-app screen",
     "Renders in the app's own theme, calm spare voice, fixed leaf icon replacing random flame/bolt/trophy. New setAppearance bridge mirrors dark mode into the shield.", "1.1.4", "Native build"),
    ("2026-07-16", "893a465", "UI", "Drift In", "Drift In setup rebuilt as 'the greenhouse door'",
     "One composed session card — task, length slider, earn preview — on warm paper. Session logic untouched.", "1.1.4", "—"),
    ("2026-07-16", "893a465", "UI", "Profile", "Profile migrated to the organic-editorial system", "Aurora ground, Playfair username, icon chips, theme-aware legal group.", "1.1.4", "—"),

    # ── 2026-07-17 ────────────────────────────────────────────
    ("2026-07-17", "279feaa", "Feature", "Shield", "Rotating shield themes",
     "15 voice variations for blocked apps and 4 for mid-focus, shown at random instead of one fixed message.", "1.1.4", "Native build"),
    ("2026-07-17", "fd19d84", "Chore", "Release", "Version bump to 1.1.4", "App Store submission — last released version.", "1.1.4", "—"),
    ("2026-07-17", "8e29898", "Bug Fix", "Performance", "Grove buttons missed taps; friend → challenge took many presses",
     "All four tabs stay mounted, so every timer tick re-rendered the whole Grove tree and starved the JS thread. Memoized the screens and gave them stable props.", "1.1.6", "—"),
    ("2026-07-17", "8e29898", "Feature", "Challenges", "Live rep counting for exercise challenges",
     "Activated the dormant MoveNet pose pipeline (a stub file had been shadowing it on every build). Camera counts reps and auto-verifies; photo check remains as fallback.", "1.1.6", "Native build"),
    ("2026-07-17", "8e29898", "UI", "Challenges", "Challenge sheet remodelled",
     "Organic-editorial restyle with LIVE badges on pose-tracked exercises and a plain-language stakes card.", "1.1.6", "—"),
    ("2026-07-17", "8e29898", "UI", "Add Task", "Add Task page rebuilt with the input at the bottom",
     "Thumb-reachable bottom dock for the task name.", "1.1.6", "—"),
    ("2026-07-17", "8e29898", "UI", "Drift In", "Info circle added, bottom tagline removed, input moved to bottom dock", "", "1.1.6", "—"),
    ("2026-07-17", "8e29898", "UI", "Theme", "Aurora backdrop extended to Stats and Grove", "", "1.1.6", "—"),
    ("2026-07-17", "8e29898", "Infra", "CI/CD", "GitHub Actions workflow for EAS builds",
     "Manual trigger with platform + profile inputs. Blocked on Apple Developer account credentials.", "1.1.6", "—"),

    # ── 2026-07-18 ────────────────────────────────────────────
    ("2026-07-18", "da10977", "Bug Fix", "Release", "Forced updates never actually fired",
     "Version lookup used app.json's bundle id (com.drift.app) but the signed app is com.sanghani.drift, so iTunes returned nothing. Corrected both.", "1.1.6", "—"),

    # ── 2026-07-19 ────────────────────────────────────────────
    ("2026-07-19", "0f42415", "Bug Fix", "Notifications", "Out-of-time notification spam",
     "Two code paths fired it, and both re-fired on every app reopen. Now latched with persisted flags: one notification per depletion, re-armed when the balance goes positive.", "1.1.6", "—"),
    ("2026-07-19", "0f42415", "Feature", "Tasks", "Location-based task suggestions",
     "Save your own places (gym, office); arriving fires a notification that opens a prefilled, editable confirm sheet. Coordinates never leave the device — no Places API.", "1.1.6", "Native build"),
    ("2026-07-19", "0f42415", "Feature", "Tasks", "Optional calendar sync",
     "Read-only import of today's events as tasks, deduped by event id so re-syncing never duplicates.", "1.1.6", "Native build"),
    ("2026-07-19", "f41ba2c", "Feature", "Tasks", "AI now classifies the task category",
     "Category picker removed entirely. Classified server-side in the same round trip that values the task, against a fixed whitelist validated on both ends.", "1.1.6", "Edge deploy"),
    ("2026-07-19", "f41ba2c", "Feature", "Calendar", "Google Calendar preferred by default",
     "Google-backed calendars detected, badged, sorted first and preselected; device calendars remain switchable.", "1.1.6", "Native build"),
    ("2026-07-19", "f41ba2c", "UI", "Add Task", "AI explanation collapsed into a tappable mark", "Was a permanent block of text; now one icon that reveals it on tap.", "1.1.6", "—"),
    ("2026-07-19", "f41ba2c", "Feature", "Discoverability", "Automatic tasks surfaced in three quiet places",
     "Optional opt-in step at the end of onboarding, a one-line dismissible nudge on Today, and a single line in Add Task. All self-removing once acted on.", "1.1.6", "—"),
    ("2026-07-19", "d03609a", "UI", "Add Task", "Repeat picker collapsed into a disclosure row", "Five always-visible pills replaced by one row that expands into a list.", "1.1.6", "—"),
    ("2026-07-19", "42112c1", "UI", "Add Task", "Estimated earnings preview + quick length chips",
     "Fills the space the category picker left; 15m/30m/1h/2h chips snap to the slider's step.", "1.1.6", "—"),

    # ── 2026-07-20 ────────────────────────────────────────────
    ("2026-07-20", "1677732", "Feature", "Navigation", "The Lab — new fourth tab for behaviour settings",
     "Holds blocked apps/hours, automatic tasks, recurring tasks and tour replay, moved out of Profile. Stats merged into The Grove to make room.", "1.1.6", "—"),
    ("2026-07-20", "1677732", "Feature", "Calendar", "Google as the default calendar source",
     "Explicit connect prompt with an iPhone-calendar fallback; auto-import became a setting (default on).", "1.1.6", "Native build"),
    ("2026-07-20", "1677732", "Feature", "Tasks", "96-entry searchable place bank",
     "Replaced the five hardcoded presets; alias matching so 'uni' finds Campus and 'grocery' finds Supermarket.", "1.1.6", "—"),
    ("2026-07-20", "1677732", "Feature", "Onboarding", "App selection required on first run, no longer Pro",
     "Gate only applies where blocking is actually possible, so builds without FamilyControls can't be trapped in onboarding.", "1.1.6", "—"),
    ("2026-07-20", "1677732", "Feature", "Onboarding", "Skip on task-picking, swipe-back across the flow", "Plus DEV jump buttons gated on __DEV__.", "1.1.6", "—"),
    ("2026-07-20", "1677732", "Bug Fix", "Onboarding", "Strictness picker removed — every option behaved identically",
     "iOS Screen Time re-applies shields on ~15-minute granularity, so 1/3/7/15 all behaved like 15.", "1.1.6", "—"),
    ("2026-07-20", "1677732", "Bug Fix", "Tasks", "Level-up modal fired on every sign-in",
     "Sign-in set screen='app' while XP was still 0, so hydrating real XP read as a level gain.", "1.1.6", "—"),
    ("2026-07-20", "1677732", "Bug Fix", "Drift In", "Screen-time payout capped at 60m instead of capping session length", "XP stays uncapped.", "1.1.6", "—"),
    ("2026-07-20", "1677732", "Bug Fix", "Tour", "Add-task spotlight landed on the wrong element",
     "Ref resolved to the parent row under view flattening; Today now scrolls to top before the tour measures.", "1.1.6", "—"),
    ("2026-07-20", "1677732", "Bug Fix", "Backend", "verify-task logged nothing on rejection",
     "A silent 429 reached the client as 'couldn't connect', indistinguishable from being offline. Every rejection path now logs a reason.", "1.1.6", "Edge deploy"),
    ("2026-07-20", "1677732", "Bug Fix", "AI Check", "Client timeout added; stopped blaming the network for server errors", "Also skips AI verification for tasks with no capturable proof, failing open.", "1.1.6", "Edge deploy"),
    ("2026-07-20", "1677732", "UI", "Theme", "Dark canvas to near-black; light CTA green lifted for contrast",
     "#1F3A2A raised to #3A6B4F — 5.7:1 on cream.", "1.1.6", "—"),
    ("2026-07-20", "1677732", "UI", "Add Task", "Slider haptics and visual pulse on step", "Via optional expo-haptics.", "1.1.6", "—"),
    ("2026-07-20", "e0410be", "Docs", "Process", "Hand-off testing notes for the unverified batch",
     "Listed what to verify in risk order; nothing in that batch was device-verified.", "1.1.6", "—"),
    ("2026-07-20", "98be1a6", "Bug Fix", "UI", "Dark-mode card edges invisible on the near-black canvas",
     "Raised ink.border 0.15→0.28 and ink.hairline 0.09→0.18.", "1.1.6", "—"),
    # ── 2026-07-29 · App Store review fixes ───────────────────
    ("2026-07-29", "7360ba8", "Bug Fix", "Release", "\"Update Required\" locked every install out, including the newest TestFlight build",
     "app.json declared version 1.0.0 while the native build was 1.1.4 (MARKETING_VERSION / CFBundleShortVersionString). The force-update gate reads Constants.expoConfig.version, which comes from app.json rather than the native build settings, so every install compared 1.0.0 against the live App Store version and blocked behind ForceUpdateModal — which has no dismiss. Set app.json and package.json to 1.1.4. The two values are independent and nothing keeps them in sync.",
     "1.1.6", "Native build"),
    ("2026-07-29", "7360ba8", "Bug Fix", "Auth", "Sign in with Apple was never shown, causing two Guideline 4.8 rejections",
     "appleSignIn.js was fully implemented but its import in OnboardingScreen.jsx was commented out and the button never rendered, so only Google was offered. We replied to Apple asserting we had it, which is why it bounced twice.",
     "1.1.6", "Native build"),
    ("2026-07-29", "7360ba8", "Bug Fix", "Onboarding", "Rating prompt fired during onboarding — Guideline 5.6.3 rejection",
     "ReviewPromptScreen was triggered by the tutorial's onDone, before the user had done anything. Moved into completeTask(): fires once ever, after the 3rd completed task, gated on a persisted AsyncStorage flag.",
     "1.1.6", "Native build"),
    ("2026-07-29", "7360ba8", "Feature", "Release", "Hidden dev override on the mandatory-update gate",
     "Recovery path for the lockout above — the gate returns before every other screen, so there is nothing else to tap. Seven taps on the sprout (or visible under __DEV__); deliberately not a plain button, which would defeat forcing a real security update. The grant is stored as the version it was issued for, so it self-clears on the next update instead of disabling the gate forever.",
     "1.1.6", "Native build"),
    ("2026-07-29", "387f630", "Docs", "Release", "Terms of Use link added to the App Store description copy",
     "Guideline 3.1.2(c) auto-rejected the submission twice for its absence. The app still ships dormant auto-renewable-subscription code, so Apple's automated check applies subscription rules regardless of the paywall being disabled, and in-app links do not satisfy the scanner — it reads the store listing.",
     "1.1.6", "—"),
    ("2026-07-29", "166eea9", "Infra", "Backend", "revenuecat-webhook recovered into version control",
     "The function was live and ACTIVE on Supabase with no source in the repo — the only copy was on Supabase's servers, so nobody could review or redeploy it. Downloaded via `supabase functions download`.",
     "1.1.6", "—"),
    # ── 2026-08-16 ────────────────────────────────────────────
    ("2026-08-16", "788c3c0", "Bug Fix", "Tasks", "Calendar-imported tasks skipped AI verification entirely",
     "Tasks created from the calendar suggestion sheet were hardcoded aiCheck: false, so tapping one claimed the credit instantly while every manually-created task went through the AI proof check. Now inherits proAccess like any other task.",
     "1.1.6", "Native build"),
    ("2026-08-16", "788c3c0", "Bug Fix", "Auth", "Users signed out at random, not just after updates",
     "safeGetSession called supabase.auth.signOut() whenever an error message matched /invalid.*refresh|refresh.*expired/i. A transient 5xx, or a cold start before the network was ready, matched that regex and destroyed the session before autoRefreshToken could retry. Supabase already emits SIGNED_OUT on a genuinely dead token, so the manual sign-out was both redundant and destructive. NOTE: a second suspected cause (loss of the Keychain AES key, which makes the encrypted session decrypt to garbage) is untouched and still live.",
     "1.1.6", "—"),
    ("2026-08-16", "20020dc", "Feature", "Growth", "Share-a-win sheet after completing a task",
     "Every third task completed in a day offers a share sheet with the task, duration and time earned, plus an App Store link. Built on React Native's built-in Share, so no new dependency.",
     "1.1.6", "Native build"),
    ("2026-08-16", "be399eb", "Feature", "Siri", "Four Siri voice commands via App Intents",
     "Check balance, create task, start a Drift In session, and today's progress. Registered through AppShortcutsProvider so they also surface in Shortcuts. App Intents needs no entitlement and no App Store Connect configuration, unlike the deprecated SiriKit.",
     "1.1.6", "Native build"),
    ("2026-08-16", "4fba037", "Feature", "Onboarding", "Onboarding slide introducing the Siri commands",
     "Fifth how-it-works slide listing the three main utterances, so the feature is discoverable rather than hidden.",
     "1.1.6", "Native build"),
    ("2026-08-16", "4fba037", "UI", "Interaction", "Buttons now give haptic feedback on press",
     "Anim.Pop accepted a `haptic` prop and silently ignored it - expo-haptics was installed but never reached the button layer. Now fires on press-in rather than onPress, so the tick lands at contact instead of reading as lag. Opt-in per call site.",
     "1.1.6", "Native build"),
    ("2026-08-16", "4fba037", "Feature", "Screen Time", "Mid-session nudge while burning earned time",
     "A silent notification (Is this really the move right now?) fires from the DeviceActivity checkpoint, capped at 4 per day. That checkpoint is the only moment iOS tells a third-party app the user is mid-session on a blocked app.",
     "1.1.6", "Native build"),
    ("2026-08-16", "9452c72", "Infra", "Screen Time", "Checkpoint cadence tightened to 5 minutes, with a hard event cap",
     "More checkpoints means more chances to nudge. Apple documents a ~15-minute floor for threshold delivery, but whether it applies to event thresholds is unverified; every 15-minute mark is still a multiple of 5, so the worst case degrades to the previous behaviour. Also a safety fix: an 8-hour balance previously armed 31 events, and if startMonitoring throws, the catch stops ALL monitoring and leaves no enforcement at all. Now capped at 17.",
     "1.1.6", "Native build"),
    ("2026-08-16", "dbd0fe1", "Feature", "Screen Time", "Block screen names the app it is blocking",
     "ShieldConfigurationDataSource is the one place iOS hands a third-party app the identity of the app being opened, and the parameter was being discarded. The shield can now say Is Instagram the move right now? The name is used only to draw that screen - the extension is sandboxed specifically to prevent moving content out, so it is never persisted or transmitted.",
     "1.1.6", "Native build"),
    ("2026-08-16", "a988d5e", "Bug Fix", "Release", "Xcode Cloud could not upload builds - versions hardcoded in Info.plist",
     "ios/Drift/Info.plist pinned CFBundleShortVersionString and CFBundleVersion to literals. Info.plist OVERRIDES the build settings, so Xcode Cloud's auto-incremented build number never reached the binary. The three extensions never hit this because their Info.plists do not declare these keys. Now reads $(MARKETING_VERSION) / $(CURRENT_PROJECT_VERSION), which also removes Info.plist as a fourth place every version bump had to be applied.",
     "1.1.6", "Native build"),
    ("2026-08-16", "a4c6895", "Bug Fix", "Release", "Archive failed - every App Shortcut utterance needs the applicationName token",
     "Apple rejects the build if any utterance omits it. One of thirteen phrases hardcoded Start Drift In. Since the display name is Drift the token renders inline, so the advertised phrasing was preserved.",
     "1.1.6", "Native build"),
    ("2026-08-16", "7b188c2", "Infra", "Release", "ci_post_clone no longer fails when Node is already installed",
     "brew install node exits non-zero when the formula is already present, and set -e turned that into a dead build before anything compiled. Newer Xcode Cloud images ship Node, so this fired intermittently depending on which image the build landed on.",
     "1.1.6", "—"),
    ("2026-08-16", "2c2ced7", "Bug Fix", "Website", "Download links on the marketing site were dead",
     "Two different App Store IDs were in circulation across docs/ (6738963592 and 6746262733) and both 404'd. The correct ID is 6778215875, verified against the real bundle id com.sanghani.drift via the iTunes lookup API. The same audit is still outstanding on driftproductivity.com, which is a separate codebase.",
     "1.1.6", "—"),
    ("2026-08-16", "2c2ced7", "Docs", "Website", "Blog section, AI and Siri articles, sitemap and structured data",
     "Adds a blog index plus posts on AI verification and Siri control, a sitemap.xml and robots.txt (neither existed before), and JSON-LD MobileApplication/Article/FAQPage markup. Published to the GitHub Pages site, NOT to driftproductivity.com - see SITEBLOG.md for that handoff.",
     "1.1.6", "—"),

    # ── 2026-08-24 ────────────────────────────────────────────
    ("2026-08-24", "0d07a1a", "Bug Fix", "AI Check", "AI Check was rejecting every submission from every live user",
     "verify-task was redeployed on 2026-08-20 making taskId mandatory with a deliberate no-fallback policy, but the client change that sends taskId never shipped - the build in users' hands is 65, which still sends only taskTitle/durationMins. Every submission returned task_id_required (400) for four days. An old client naming a task by TITLE now gets the row looked up instead: the lookup runs through the caller's own RLS-scoped client and returns a real row, so created_at, minutes and the attempt count still come from the database and the time gate still holds - the title only chooses WHICH of the caller's own rows is being checked. user_id is pinned explicitly because the 'tasks: parent select' policy would otherwise let a parent's submission resolve onto a child's identically-named task. Temporary: delete once the taskId-sending build is the minimum supported version.",
     "1.1.7", "Edge deploy"),
    ("2026-08-24", "0d07a1a", "Bug Fix", "AI Check", "Server error messages never reached the user - everything read as a bare status code",
     "The client looked for the error body at res.error.context.response. In functions-js error.context IS the Response; there is no .response wrapper, so body stayed null and every status under 500 fell through to a generic 'the AI service rejected the request (error N)' alert. That is why a four-day outage surfaced as an unexplained 400 instead of the server's own 'Update Drift'. The 402 paywall, 425 too-early, follow-up-question and ai_error branches all read body, so they were silently dead too.",
     "1.1.7", "—"),
    ("2026-08-24", "0d07a1a", "Infra", "AI Check", "Three commits of undeployed verify-task work went live",
     "The deployed function was pinned at the 2026-08-20 16:18 build, predating retroactive-task support and the ask-a-clarifying-question-before-rejecting flow. Caught by diffing the downloaded artifact against the repo - worth doing routinely, since nothing in the deploy path reports drift.",
     "1.1.7", "Edge deploy"),
    ("2026-08-24", "ac41f39", "Bug Fix", "AI Check", "Time gate fired as an unexplained error on the shipped build",
     "The gate (no proof until half the task duration has elapsed) is server-only behaviour that has never shipped in a client. Build 65 has no countdown, no 'unlocks in 30 min' copy and no branch for 425 - it reads only 402 and 429 by status - so a 60-minute task had a 30-minute window where AI Check just errored with no visible reason. The gate now applies only to clients that send a taskId, which are exactly the clients that can render the countdown and the reason. Same class of mistake as the 400 above: a rule enforced server-side that the client in users' hands cannot express.",
     "1.1.7", "Edge deploy"),
    ("2026-08-24", "2282249", "Bug Fix", "AI Check", "Legacy title lookup could block a task the user had never verified",
     "The compat path resolves a task by title, and same-title duplicates turn out to be the norm rather than an exception - production carries up to 23 unfinished rows under one title, spanning 19 days, because people re-add 'Make Bed' every morning. Newest-first lands on today's instance correctly, but the client marks ITS row done locally rather than whichever row the server stamped, so two same-titled tasks added on one day could diverge and the next honest submission would come back 'already verified'. Selection now prefers a row that is neither done nor already stamped. Replay protection is unaffected: when the replayed row is the only candidate it is still the one picked. A failed lookup now returns 503 rather than 404, which had been telling users to refresh a list that was fine.",
     "1.1.7", "Edge deploy"),

    # ── 2026-08-27 ──────────────────────────────────
    ("2026-08-27", "—", "Bug Fix", "Payments", "The hard paywall never rendered for anyone - every new user got the full app free",
     "The gate read `userId && !proAccess && !subLoading`, and `loading` was cleared in exactly one place: the finally of checkEntitlement(). The init effect awaited ensureConfigured() BEFORE that, outside any try/catch, and Purchases.configure() throws synchronously when NativeModules.RNPurchases is absent (purchases.js throwIfNativeModuleNotAvailable). require('react-native-purchases') still succeeds in that case - the JS ships, the pod is what is missing - so the !Purchases guard never caught it. The IIFE rejected, loading stayed true forever, and the paywall was unreachable on any build without the native module linked. Same failure on a hung getCustomerInfo(), which had no timeout. Root cause under the symptom: the gate FAILED OPEN, so 'entitlement unknown' resolved to 'grant everything' on a paid-only app.",
     "1.1.7", "—"),
    ("2026-08-27", "—", "Bug Fix", "Payments", "Entitlement now fails closed, without paywalling subscribers on a flaky connection",
     "useSubscription gained `resolved` (guaranteed to flip within 8s via a timeout) replacing `loading`; undecided now renders the boot splash, never the app. The two sources are tracked separately as answered-vs-unreadable, because 'no entitlement' and 'could not ask' are different facts: only a real answer may overrule a previously-confirmed subscriber. The last definitive Pro answer is cached per user in AsyncStorage, so a payer boots straight in offline while a never-Pro user meets the paywall in every failure mode. A timeout or network error is barred from clearing that cached flag, or one bad request would lock a subscriber out on their next cold start too.",
     "1.1.7", "—"),
    ("2026-08-27", "—", "Bug Fix", "Screen Time", "The native shield treated every user as Pro",
     "setProStatus(true) was hardcoded in an on-mount effect, left over from the free-for-everyone era. The Screen Time extension therefore applied Pro behaviour to accounts that had never paid. Now tracks proAccess.",
     "1.1.7", "—"),
    ("2026-08-27", "—", "Feature", "Payments", "Paywall reflects the plan the user just built in onboarding",
     "The picked tasks and the minutes they are worth (run through the same capReward() the app uses on completion, so the advertised number is the earned number) now open the paywall as a reveal beat, and stay on the offer card. Mirroring onboarding answers is the highest-leverage change available on a paywall - Noom converts >10% of quiz completers against a ~2.7% median - and multi-page onboarding paywalls convert ~37% better than single-page. Reveal shows once per install.",
     "1.1.7", "—"),
    ("2026-08-27", "—", "Feature", "Payments", "Yearly/Monthly selector, defaulting to yearly",
     "Annual subscribers retain ~44% at 12 months against ~17% monthly - roughly a 3x LTV gap at the same price - and for Drift's under-18 users annual clears Apple's Ask to Buy parental approval once instead of putting a recurring charge on a parent's statement. The savings badge is computed from the two live StoreKit prices, never hardcoded. If the annual product is missing from the offering the option disappears entirely rather than rendering a yearly price over a monthly package, which would be a false price on a paid screen.",
     "1.1.7", "—"),
    ("2026-08-27", "—", "Feature", "Payments", "Price moved to $4.99/month and $29.99/year, trial to 7 days",
     "$0.99 sat at roughly one seventh of the category median ($6.68/mo overall, $9.70 Health & Fitness) and one twentieth of Opal. High-priced apps convert downloads about 2x better than low-priced (2.7% vs 1.5% D35) because price pre-filters for intent, and 1-year retention between hard-paywall and freemium apps is statistically identical. Trials under 4 days convert at 25.5% against 42.5% for 17-32 days, with 84% of 3-day cancellations landing by Day 1. Repriced with zero subscribers to grandfather, since the paywall had never rendered.",
     "1.1.7", "App Store Connect"),
    ("2026-08-27", "—", "Bug Fix", "Payments", "Client expected product IDs that do not exist in App Store Connect",
     "PRODUCT_MONTHLY/PRODUCT_ANNUAL were drift_pro_monthly/drift_pro_annual; the real products are com.drift.pro.month and com.drift.pro.annual. Harmless for the solo plans, which resolve through RevenueCat package types rather than raw IDs - which is precisely why it went unnoticed. The family tiers are matched by ID strictly, in pickFamilyPackage and in the webhook's seatsForProduct regex, and those already agreed at drift_family_1..5.",
     "1.1.7", "—"),
    ("2026-08-27", "—", "Feature", "Onboarding", "First-run app picker and tour moved to after the paywall",
     "Both were triggered at signup and merely happened to be hidden behind the paywall's full-screen render - ordering by z-index, not by intent. Now queued and drained on proAccess. They are premium onboarding, not a preview: the picker asks for the Screen Time permission and the tour explains features nobody can use yet, so spending them on someone about to hit a paywall burns the highest-intent minutes a user will ever give us. The first session after purchase is also where early churn is decided.",
     "1.1.7", "—"),
    ("2026-08-27", "—", "Bug Fix", "Auth", "Users signed out at random, and permanently",
     "encryptedAuthStorage.getItem() wrapped the whole method in one try/catch whose fallback was `return raw` - the ENCRYPTED BLOB. getAuthCipherKey() is deliberately allowed to throw so a transient Keychain miss cannot mint a new key and orphan the session, but that throw landed in the catch-all, so Supabase was handed {\"iv\":...,\"value\":...}. It parses as valid JSON, has no access_token, so Supabase concluded the session was corrupt, signed the user out AND overwrote the storage key - destroying the ciphertext the next launch needed. A transient miss became a permanent logout. Trigger: the key is stored AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY and backgroundRefresh.js registers a background task on a 15-minute floor, so iOS can wake the app after a reboot but BEFORE the first unlock, when that Keychain item genuinely cannot be read. No UI is on screen, so nothing looks wrong until the user next opens the app. The encrypted branch now has its own catch returning null - same contract as the wrong-key path beside it - so the read reports \"no session this launch\" and leaves the ciphertext for the next unlocked read. JSON.parse failure keeps its own catch returning raw, since an unknown shape should not be destroyed either.",
     "1.1.7", "—"),
    ("2026-08-27", "—", "UI", "Payments", "Paywall opens on the plan that matches the account type",
     "The who-is-using-Drift selector always defaulted to \"Just me\", so a parent account landed on the solo plan and had to find the selector to reach the only tier that covers their children. PaywallScreen now takes accountType and starts a parent on Family (1 child, the cheapest usable tier) and a personal account on Pro. Both remain reachable from the selector either way - this only changes where each account starts. Children never reach the paywall; they render in ChildShell above it, entitled through their parent.",
     "1.1.7", "—"),
    ("2026-08-27", "—", "Feature", "Auth", "Sign-in is email only - Google and Apple buttons removed",
     "Product decision. Also removes an accidental dependency: the buttons were gated on google.isConfigured, which reads EXPO_PUBLIC_GOOGLE_*_CLIENT_ID from a gitignored .env. Behaviour therefore depended on whether a .env existed at build time - visible but non-functional in Expo Go (Google no longer accepts exp:// redirect URIs), absent entirely from Xcode Cloud builds since CI never recreates .env, and silently back the moment anyone wired those vars into CI. Now explicit. OAuthButtons and oauthSignIn.js / appleSignIn.js are kept intact, not deleted, so re-enabling is a one-line change at the single call site. NOTE for whoever re-enables it: Guideline 4.8 requires Apple sign-in alongside Google, so ship both or neither.",
     "1.1.7", "—"),
    ("2026-08-28", "—", "Bug Fix", "Payments", "Nobody could ever subscribe - the app shipped a RevenueCat key for a different app",
     "Purchases.configure() was called with appl_OetkgVkCSGdSfmrXdrqCElOjgIs, which is not the public key for com.sanghani.drift; the dashboard's key is appl_kjgnLRndYGRvEpkIetTELaBUTVZ. The value came from a fallback in useSubscription.js and .env sets no EXPO_PUBLIC_RC_IOS_KEY, so the stale key is what every build has shipped since launch - including 1.1.6, live on the App Store. The SDK identified Drift as another app, so getOfferings() always returned \"none of the products registered in the RevenueCat dashboard could be fetched\" and every purchase attempt failed with no_offering. It went unnoticed because PaywallScreen falls back to hardcoded $4.99/$29.99 prices when offerings are missing, so the paywall looked healthy while the revenue path was dead. The catalogue itself was fine all along: 7 products on the `pro` entitlement in the `default` offering, with com.drift.pro.month and com.drift.pro.annual already Approved. Purchases still require the Paid Apps Agreement to leave Pending User Info - it has no bank account on file, so Apple serves no products regardless.",
     "1.1.7", "Native build"),
    ("2026-08-28", "\u2014", "UI", "Sleep Guard", "NFC sheet says what the tap is for, and rejects a wrong tag on the sheet itself",
     "iOS renders the NFC sheet and exposes only two strings plus an error line, and both flows shared one hardcoded prompt. It was wrong for registration: a first-time user was told to hold their phone near \"the Drift tag\" when nothing had been shipped to them - they were designating a blank sticker, and the copy read like a missing package. Registration now says \"the tag you want to use\", arming says \"your tag to start the night\" and confirms with \"Night started. Your apps are locked until morning.\" scanTag also takes an expected UID, so arming with the wrong tag fails on the sheet in red instead of showing a green check and contradicting it with an alert a moment later.",
     "1.1.7", "Native build"),
    ("2026-08-28", "\u2014", "UI", "Sleep Guard", "A bedtime moment when the tag is tapped",
     "Arming locks every blocked app until morning - the most consequential action in the app, and previously the most invisible: the NFC sheet closed and a card quietly changed state. The screen now goes to night, a crescent rises, and the copy states what happened and what is waiting in the morning. A room going dark rather than a celebration. Auto-dismisses after ~4s, any tap skips it, and Reduce Motion collapses it to a short fade. Built on RN Animated to match Anim.jsx, all on useNativeDriver so it does not contend with the JS thread while the shield is applied.",
     "1.1.7", "\u2014"),
    ("2026-08-28", "8f645ab", "Bug Fix", "Auth", "Cold launch from an email link silently did nothing",
     "Live in 1.1.6. Tap a Supabase verification link while Drift was backgrounded and it worked; tap it after iOS had reclaimed the app and nothing happened - same user, same link, which is why it read as flaky rather than broken. Under the scene lifecycle both routes to JS are shut at willConnectTo: Linking.getInitialURL() reads only bridge.launchOptions[...URLKey] (RCTLinkingManager.mm:157) and UIKit never populates that key for a scene-based app, while RCTLinkingManager.application(_:open:) merely posts RCTOpenURLNotification, which nothing is listening for before the bundle runs. SceneDelegate forwarded immediately and therefore hit neither. The URL is now held and replayed on RCTContentDidAppearNotification - posted by the Fabric root view once React mounts - plus 0.4s for the gap before Drift.jsx registers its listener, with a 6s timer backing that up in case content appeared before the scene finished connecting. Universal links had the same hole. Because replay makes redelivery routine, the drift://add-friend handler gained the dedupe guard the auth handler already had, claiming the URL BEFORE its first await so two deliveries in one tick cannot both send a friend request. Verified on device: cold-launch email link opens signed in.",
     "1.1.7", "Native build"),
    ("2026-08-28", "426c33e", "Feature", "Action Plan", "Build a screen-time plan from a target, a bedtime and a baseline",
     "Requested for the JHU pilot: somewhere in the app to build a concrete plan rather than a vague intention. Five answers - typical daily minutes on blocked apps, the target, phone-down time, hardest stretch of the day, what they will do instead - and Drift derives the daily task minutes needed to fund the target, the blocked-hours windows behind it, and the weekly and yearly totals. Deliberately NOT an AI call, unlike every other judgement in the app: a plan someone commits to should be arithmetic they can check, it has to open instantly and work offline, and the same answers must always give the same plan or revising becomes a slot machine. The figure that does the work is the exchange rate - capReward caps rewards at half a task's length, so an hour of scrolling costs two hours of real work. The baseline is self-reported, seeded from today's actual spend, because Apple does not expose Screen Time totals to apps and Drift only knows the minutes it has itself unlocked. Applying MERGES windows into existing blocked hours, matched by id, so re-applying replaces only what the plan created and never drops a window the user set themselves; it also moves the sleep-guard reminder to the phone-down time so the two do not make different promises.",
     "1.1.7", "\u2014"),
    ("2026-09-07", "97150ce", "Feature", "Lockbox", "Put the phone in an AR box, and a session runs until it comes out",
     "Drift In gains a Lockbox mode: place a box on a real surface through ARKit (a lit cage with a live preview that follows the surface), set the phone inside screen up, and the session starts itself when the phone is flat and still. CoreMotion watches for the phone leaving; a 5-second grace window, then the session is lost. Leaving the app is treated exactly as lifting the phone - iOS gives an app no way to block the home swipe, so the countdown follows the user out as a scheduled notification rather than ticking on a screen they cannot see. A lock-seal animation marks the start. Ten commits through 6a11773; the fixes among them (camera left running at placement, a stale closure pinning every session to 25 minutes, an AR error that started a session with no box) never shipped.",
     "1.1.7", "\u2014"),
    ("2026-09-08", "90fa7e1", "Feature", "Entitlement", "Cohort redemption codes for partner programmes",
     "Codes tied to a named cohort with a per-code grant length, for the Johns Hopkins teen study (50 days from each redemption). Extends schema_v10's redeem_codes rather than building beside it, and grants through pro_overrides so is_pro() needed no change. redeem_cohort_code() does the whole redemption under a row lock - the edge function's read-modify-write on uses let two people take the last seat of a capped code. Never shortens an existing grant. Adds email verification and per-user/per-IP rate limits the function lacked, and revokes the RPC from clients (it takes the uid as a parameter). Entry point is a quiet 'Have a cohort code?' on the paywall, the only screen a non-subscriber can reach. cohort_report() gives redemption counts for the research team. Includes 04a5c37: the confirmation sheet was torn down with the paywall before it could paint.",
     "1.1.7", "\u2014"),
    ("2026-09-18", "79182e1", "Security", "Entitlement", "Server-side Pro gating is back, behind a database switch",
     "verify-task and evaluate-task computed whether the caller was Pro and discarded the answer - the 402 was commented out until Apple IAP was re-enabled. It now fires when app_config.enforce_pro_gating = 'true', flipped in the SQL editor with no deploy either way. Read only for unentitled callers, cached 60s; a failed read keeps the last value seen. Switched ON 2026-09-19 after the Paid Apps agreement went active.",
     "1.1.7", "\u2014"),
    ("2026-09-19", "802836b", "Bug Fix", "Payments", "Purchases by customers with an anonymous RevenueCat id never reached the server",
     "revenuecat-webhook dropped any event whose app_user_id was an $RCAnonymousID and returned 200, so RevenueCat never retried. RevenueCat defines app_user_id as the LAST-SEEN id, and a customer who first opened Drift signed out carries their Supabase id only as an alias - Riaan's own record is exactly that shape. With gating on, such a payer would have been refused AI Check. The account is now resolved across app_user_id, original_app_user_id and aliases. Also fixed: an update matching no profile reported success.",
     "1.1.7", "First real purchase end-to-end not yet observed"),
    ("2026-09-08", "0ac6369", "Bug Fix", "Paywall", "Free trial advertised to people who had already used it",
     "The paywall read the trial length off the PRODUCT and never asked whether the PERSON was eligible; checkTrialOrIntroductoryPriceEligibility was called nowhere. Someone who had trialled and cancelled saw 'START MY 7 FREE DAYS' and was charged immediately. Now fails closed per RevenueCat's guidance: only ELIGIBLE shows a trial. Also removed trialDays || FALLBACK_TRIAL_DAYS, which promised seven days whenever a product had no intro offer at all. An App Store 3.1.2 risk as well as a trust one.",
     "1.1.7", "Ineligible-tester sandbox check not run"),
    ("2026-09-19", "16b1e2d", "Feature", "Reviews", "Ask for a review up to three times a year, and never for five stars",
     "Drift asked once ever, after the third task, spending one of Apple's three yearly prompts and discarding the rest. reviewPrompt.js now allows three asks in a rolling year, 90+ days apart - Apple's throttle is silent, so a second ask inside a week is simply wasted. Adds a trigger after a completed focus or Lockbox session. Copy changed from 'A 5-star review' to 'A review': Apple permits asking for a review, not a rating, and the app was rejected once already over prompting (5.6.3).",
     "1.1.7", "Prompt only displays in App Store builds"),
    ("2026-09-18", "c79f41c", "Feature", "Analytics", "Record the answer to the Screen Time permission prompt",
     "The status was used to choose the next screen and then discarded, so a user who refused permission looked identical to one who never got round to it. Adds a screen_time_authorized event (approved / denied / unavailable / error). The JHU pilot reports participants as redeemed, authorized, activated; the middle step only exists if it is recorded.",
     "1.1.7", "\u2014"),
    ("2026-09-17", "7aaa9ee", "Bug Fix", "Shield", "White border around the block screen in the app switcher",
     "The switcher snapshots the BLOCKED app's window, and the shield was composited inside it with an opaque background and no blur style, leaving that app's background at the edges. Passing a material makes iOS composite across the full snapshot; the background is drawn over it, so the shield stays solid. Verified on device.",
     "1.1.7", "\u2014"),
    ("2026-09-03", "20646bc", "Bug Fix", "AI Check", "Valid photo proof rejected by a rubric that ignored the photo",
     "Tasks classed as uncapturable ('learn', 'study') were judged 'on the written account alone', but a user may submit a photo with no text - so the judge saw '(none given)' and rejected deterministically. The rubric now branches on media. It also stops grading quality (errors in handwritten working are evidence the work was done) and stops asking the judge to establish authorship, which no photograph can settle - a deliberate product decision recorded in the file header.",
     "1.1.7", "\u2014"),
    ("2026-09-03", "773216b", "Bug Fix", "Auth", "A rate-limited token refresh permanently signed users out",
     "auth-js retries a refresh only for 502/503/504/52x/530; anything else, including GoTrue's 429 and a 500 under load, wipes the session exactly like a revoked token. That is the 'random' logouts. A narrow shim relabels 429/500 on the refresh endpoint as 503 so auth-js backs off; a real invalid_grant still signs out. SIGNED_OUT events now record whether the app asked for them.",
     "1.1.7", "\u2014"),
    ("2026-09-03", "b334eb8", "Bug Fix", "Force update", "The update gate compared marketing versions only, so it never fired within a release",
     "Builds 118-123 are all '1.1.7', so a user on 118 was never asked to update to 123. Adds a build-number check via expo-application, scoped by min_ios_build_version so a stale minimum cannot lock out a later release line - the 2026-07-29 class of lockout. Also replaced ios_store_url, still the 'idYOUR_APP_ID' placeholder the update button would have opened.",
     "1.1.7", "\u2014"),
    ("2026-09-11", "ca80da3", "Bug Fix", "Social", "Every screen-time sync after the first of the day failed",
     "schema_v7 declared screen_time.updated_at inside CREATE TABLE IF NOT EXISTS on a table that already existed, so the column was never created while its trigger was, and threw on every UPDATE. The first write of a day INSERTs and succeeds, which is why the friends leaderboard showed stale screen time rather than none. Server-side; verified live 2026-09-19.",
     "1.1.7", "\u2014"),
    ("2026-09-11", "f61bbd1", "Infra", "Dependencies", "expo-constants and react-native-svg aligned with Expo SDK 54",
     "expo-constants was pinned ^57.0.8 against SDK 54, which expects ~18.0.14; iOS tolerated it and Android did not compile. react-native-svg fixed for Fabric registration. Also 040f48c: the new store_unavailable purchase reason mapped to real copy instead of being shown to users verbatim.",
     "1.1.7", "\u2014"),
    ("2026-09-19", "81d40da", "Feature", "Cohort codes", "Study participants enter their participant ID when they redeem a code",
     "The Johns Hopkins pilot reports per participant keyed on the study's own IDs, never names or emails. A code can carry participant_id_format; when set, redemption asks for the ID, checks the format, refuses one already used on that code, and stores it uppercased so 'jhu-007' and 'JHU-007' are one person. No seat is spent until the ID is accepted, and codes without a format are unchanged. cohort_participants(cohort) returns the funnel by ID only.",
     "1.1.7", "\u2014"),
    ("2026-09-19", "5ef1f3a", "Feature", "Analytics", "Blocking an app is finally recorded on the server",
     "Apple's picker keeps the selection on the device and nothing wrote the blocked_apps table, so a user who blocked apps was indistinguishable from one who never did - the 'activated' step of the pilot funnel. Now logs counts only (apps, categories, web domains), never names or tokens.",
     "1.1.7", "\u2014"),
    ("2026-09-19", "affed23", "Feature", "Analytics", "Screen views recorded per tab",
     "trackScreen existed since analytics landed but nothing ever called it, so which features people use was invisible. Fires once per tab change.",
     "1.1.7", "\u2014"),
    ("2026-09-19", "c006b06", "Bug Fix", "Analytics", "Failed event uploads were silently discarded",
     "supabase-js returns insert errors rather than throwing them, so the bare try/catch around the flush hid every rejected batch; a day with no events read exactly like a day with no users. Dev builds now log the failure. Found while verifying the pilot funnel on device.",
     "1.1.7", "\u2014"),
    ("2026-09-17", "7aaa9ee", "Bug Fix", "Screen Time", "White border around the block screen in the app switcher",
     "The shield drew an opaque colour with no background blur style, so the blocked app's own window showed through as a white frame in the switcher snapshot, on every blocked app regardless of theme. A material makes iOS composite the shield across the whole snapshot; the opaque ground keeps the shield itself solid in use. Verified on device.",
     "1.1.7", "\u2014"),
    ("2026-09-19", "c79f41c", "Feature", "Analytics", "The answer to Apple's Screen Time prompt is recorded",
     "Nothing works without that permission and the answer was used then thrown away, so a signup that never blocked anything looked the same as one that refused. Wrapped at the bridge layer so every path that asks is covered.",
     "1.1.7", "\u2014"),
    ("2026-09-27", "e1f32a0", "Bug Fix", "Screen Time", "Screen Time permission popup nagged on every open",
     "AuthorizationCenter briefly reports notDetermined on a cold launch, and the app trusted that single read, so users who had already granted access were asked again every time. Now re-reads before believing it and caps the prompt at once a day.",
     "1.1.8", "Native build"),
    ("2026-09-27", "e1f32a0", "UI", "Lab", "Lockbox setup, action plan and sleep guard moved to sliders",
     "Lockbox setup uses the Drift In layout with a 15m-5h PlantSlider and the reward capped at 60m. Action plan and sleep guard swap free-entry fields for sliders and lose most of their copy. The sleep-in-another-room card shows once after onboarding, then lives in The Lab.",
     "1.1.8", "\u2014"),
    ("2026-09-29", "0a2ebee", "Feature", "Lockbox", "Lockbox rebuilt: camera-style placement, real in-box check, screen-off sessions",
     "Placement is full screen like the Camera app and the box is pinned to an ARAnchor with a saved world map, so it stays put when the camera pauses and resumes. 'In the box' now means the AR camera tracked the phone into the box's footprint; before, any flat and still phone counted, including one a metre away. The screen may turn off mid-session: CMSensorRecorder logs motion while suspended and the stretch is judged on return. Picking the phone up brings the camera back with a 10s grace period. Commits 2031aeb, 3abe58d, 868cfb5, 302a1fb.",
     "1.1.8", "Native build"),
    ("2026-09-29", "3abe58d", "Bug Fix", "Lockbox", "Lockbox could leave an invisible layer that swallowed every tap",
     "Placement ran in a presented Modal that could stay on screen after its view unmounted, covering the app. Lockbox now asks the shell to hide its header and tab bar instead of presenting a Modal.",
     "1.1.8", "\u2014"),
    ("2026-09-29", "0a2ebee", "Feature", "Live Activity", "Lock screen countdown keeps running while the app is suspended",
     "The Live Activity now carries an end date, so iOS counts down on its own. Lockbox sessions start one with their real duration and a Lockbox heading, and the session end is also scheduled as a notification.",
     "1.1.8", "Native build"),
    ("2026-09-29", "4073d1c", "Feature", "Paywall", "Separate Pro and Family paywalls, cut to the essentials",
     "Personal accounts see only Drift Pro; parent accounts see only Drift Family with a 1-5 kids selector. The offer is a headline, three benefits, the plan, one button and one row of Restore / Terms / Privacy / code / Sign out. Required App Store disclosures unchanged. Also b3ec9ca.",
     "1.1.8", "\u2014"),
    ("2026-09-29", "3d70e79", "Bug Fix", "Paywall", "Restore with no purchases showed 'Nothing to restore' even when the App Store was unreachable",
     "A StoreKit error was reported the same as an empty restore. It now says the App Store couldn't be reached. Terms and Privacy links point at driftproductivity.com like the rest of the app, and RevenueCat's error logs no longer red-screen dev builds.",
     "1.1.8", "\u2014"),
    ("2026-09-29", "454e3db", "Bug Fix", "Auth", "Sign-up email had no code, so the code screen could never be completed",
     "Supabase was generating an 8-digit OTP (mailer_otp_length = 8) but the Confirm signup template only contained the confirmation link, so the code the app asks for never reached the user. The live template now shows the code and puts it in the subject. Recorded in supabase/templates/confirmation.html.",
     "1.1.8", "Dashboard template"),
    ("2026-09-29", "59904fe", "Feature", "Family", "Kids manage app access behind the parent PIN",
     "'Manage app access' opens a PIN pad; the right parent PIN opens Apple's picker directly. Removes the ask-to-allow request flow and the parent's App requests queue.",
     "1.1.8", "\u2014"),
    ("2026-09-29", "b3ec9ca", "Feature", "Family", "Weekly family stats on the parent home",
     "Once a kid joins, the family code and PIN move into the profile sheet and the home shows This week: tasks done, minutes earned, best streak, and a 7-day bar chart. Each kid row shows minutes left, tasks this week and streak.",
     "1.1.8", "\u2014"),
    ("2026-09-29", "b3ec9ca", "Bug Fix", "Payments", "Family seats were never enforced",
     "Any family plan covered unlimited children. schema_v19 adds family_seats() as the one definition used by is_pro() and join-family; the RevenueCat webhook writes the purchased seat count, grants and codes can carry seats, and join-family refuses when no seat is free. Backfill keeps grant-covered kids. Applied and deployed 2026-09-29, verified live 2026-10-01.",
     "1.1.8", "SQL migration, Edge deploy"),
    ("2026-09-29", "bb56a59", "Chore", "Dev", "Signing out of the team test address deletes that account",
     "So driftappcontact@gmail.com (and +tag variants) can be reused for fresh sign-up tests. Uses the existing delete-account function, which only acts on the caller. Scoped to that address only; also in release builds. 4bf228a stops the resulting stale-session error from red-screening dev builds.",
     "1.1.8", "\u2014"),
    ("2026-10-01", "56843dd", "Bug Fix", "Lockbox", "A finished Lockbox session could pay out twice",
     "finishSession read the session, appended history, then cleared it, with nothing stopping a second caller in between. The countdown, the grace ticker and the End button can all settle at once, so overlapping calls each saw the session and each wrote a paid record. It is now serialized; the second caller gets null.",
     "1.1.8", "\u2014"),
    ("2026-10-01", "56843dd", "Bug Fix", "Payments", "An out-of-order EXPIRATION could revoke a renewed subscriber",
     "The webhook only de-duplicated by event id, and RevenueCat can redeliver out of order. Writes now apply only if the event is at least as new as the last applied one (event_timestamp_ms vs rc_last_event_at, checked in the UPDATE). Also, the ledger row was written before the profile update, so a delivery that 500'd was dropped as a duplicate on retry; it is now written after. Deployed 2026-10-01.",
     "1.1.8", "Edge deploy"),
    ("2026-10-01", "56843dd", "Bug Fix", "Codes", "A class redeeming a study code on one school network was blocked after 20",
     "The per-IP hourly limit counted successful redemptions as attempts. It now counts failed guesses only, which is what brute force produces. Deployed 2026-10-01.",
     "1.1.8", "Edge deploy"),
    ("2026-10-01", "56843dd", "Bug Fix", "Screen Time", "Background shield blocked every app category for non-Pro users",
     "The DriftMonitor extension forced .all categories for any non-Pro user when the balance ran out, while the in-app path had already moved to honouring the user's picks. The extension now matches: picks win, and .all is only the fallback when nothing is picked.",
     "1.1.8", "Native build"),
    ("2026-10-01", "56843dd", "Bug Fix", "Codes", "Redeeming a dated code after a revoke restored permanent access",
     "redeem_cohort_code's never-shorten rule treated a revoked grant (granted = false, expires_at null) as permanent, so any later 30-day code came back permanent with the old child seats. schema_v20 only honours an existing grant that is live. Applied (20261001000001 confirmed in the live migration history 2026-10-11).",
     "1.1.8", "SQL migration"),
    # ── 2026-10-11 ────────────────────────────────────────────
    ("2026-10-11", "f06f1a2", "Feature", "Billing", "Free tier for personal accounts",
     "The hard paywall turned away teens, who mostly can't start an App Store subscription without a parent's card. Free: up to 3 blocked apps/categories/sites, 3 photo-verified tasks a day (flat duration-based credits), plant stages 1-3, focus timer. Pro: unlimited picks and tasks, AI-valued credits, Lockbox, blocked hours, repeating tasks, stages 4+, challenges. Family stays a hard paywall. verify-task gives non-Pro callers app_config.free_daily_tasks approved checks since their local midnight, then 402 free_limit; is_pro() unchanged. Migration applied and verify-task deployed 2026-10-11, both verified live.",
     "1.2.0", "Native build, SQL migration, Edge deploy"),
    ("2026-10-11", "f06f1a2", "Feature", "Screen Time", "App picker caps free users at 3 picks",
     "Apple's picker has no selection limit and was bound straight to the saved selection, so every tap persisted (and was shielded) before anything could object. It now edits a draft: Done is disabled over the cap and Cancel keeps the old selection. Also fixes swipe-to-dismiss leaving the picker's promise unresolved.",
     "1.2.0", "Native build"),
    ("2026-10-11", "f06f1a2", "Feature", "Paywall", "Pro upgrade sheet, and upgrade buttons that work",
     "The paywall doubles as a closable Pro sheet for personal accounts. Every upgrade entry point (profile row, challenges, repeating tasks, AI info, picker limit) was a no-op; they now open it, as do the free-plan limits, Lockbox, blocked hours and the plant cap.",
     "1.2.0", "\u2014"),
    ("2026-10-11", "f06f1a2", "Feature", "Onboarding", "New users go straight to picking apps and the tour",
     "The first-run sequence waited for proAccess, i.e. for a purchase. With the free tier it runs right after sign-up.",
     "1.2.0", "\u2014"),
    ("2026-10-11", "f06f1a2", "Feature", "Reviews", "Rating prompt after the first completed task and on reaching Sapling",
     "Was after the third task only. The first earned unlock is the happiest moment in the app; onboarding never completes a task, so this stays clear of the 5.6.3 rejection. reviewPrompt.js still caps asks at 3 a year, 90 days apart.",
     "1.2.0", "\u2014"),
    ("2026-10-11", "e82b13b", "Bug Fix", "Screen Time", "Screen time drained while the phone was locked or idle",
     "When iOS hadn't reported usage yet, Drift charged wall-clock time since it was last in the foreground, and a one-shot failsafe for balances under 15 minutes marked the whole balance spent at its deadline. Both billed a locked phone and time in unblocked apps. The DeviceActivityMonitor usage counter is now the only source of drain; the heartbeat and failsafe are gone. The visible balance can trail real use by one 5-15 minute checkpoint; the shield itself does not lag.",
     "1.2.0", "Native build"),
    ("2026-10-11", "f72e835", "Bug Fix", "Website", "GitHub Pages site advertised $0.99/month after a 3-day trial",
     "The docs/ pages were never updated when Pro was repriced to $4.99/$29.99 (0e7cd87). Six pages and the structured-data price now match driftproductivity.com. Live on Pages since 2026-10-11, independent of the app.",
     "1.2.0", "\u2014"),
    ("2026-10-12", "90dc57e", "Feature", "Billing", "Loyalty pricing: monthly Pro drops 50\u00a2 every 2 months, down to $2.99",
     "$4.99 for months 0-1, then $4.49, $3.99, $3.49 and $2.99 from month 8, counted over an unbroken paid run (trial days excluded). Unsubscribing or lapsing resets it. Apple won't let an app change one subscriber's price, so each step is a promotional offer on com.drift.pro.month (loyalty_449/399/349 for 2 months, loyalty_299 for 12) that the subscriber confirms once; it starts at their next renewal. The webhook keeps profiles.sub_paid_since (guarded like the other subscription columns). Ships switched off: needs schema_v22 pushed, the webhook deployed, the four offers in App Store Connect, the subscription key in RevenueCat, then app_config.loyalty_pricing = 'true'.",
     "1.2.0", "SQL migration, Edge deploy, App Store Connect"),
    ("2026-10-12", "36aef9e", "UI", "Paywall", "Simpler Pro sheet, and it shows loyalty pricing",
     "Down to a name, one line on what Pro adds, two plan rows and one button (trial on the button), from a two-line headline, four bullets and tiles. Monthly reads 'Your price drops every 2 months you stay, down to $2.99/mo' using Apple's localized floor price, only while loyalty_pricing is on and the offer exists; the terms add that each lower price is offered in the app to accept. Apple 3.1.2 items unchanged.",
     "1.2.0", "\u2014"),
    # ── 2026-10-26 ────────────────────────────────────────────
    ("2026-10-26", "cf38bc0", "Feature", "i18n", "App available in 20 languages",
     "English plus Simplified/Traditional Chinese, Hindi, Spanish, French, Arabic, Portuguese, Russian, Indonesian, German, Japanese, Turkish, Vietnamese, Korean, Italian, Polish, Ukrainian, Thai and Dutch. English-as-key tr() with lazy-loaded catalogs; follows the device language or a picker in Profile (switching reloads the JS). Push notifications, AI feedback, the Screen Time shield/widgets and iOS permission prompts are translated too. Machine-authored translations, not reviewed by native speakers. Arabic text is translated but the layout is not mirrored.",
     "1.3.0", "Native build, Edge deploy"),
    ("2026-10-26", "cf38bc0", "Security", "Privacy", "Parental consent before a child can join a family",
     "COPPA needs verifiable parental consent before collecting data from under-13s. Parents now see a direct notice (what is collected, who sees it, retention, rights) and consent; the Drift Family purchase is the verification method. join-family refuses a code until the family has consented (deploy join-family only once 1.3.0 is live, or current-version families can't add children). Parents can view, delete per child, or withdraw consent (erases every child). Consent is versioned and logged in parental_consent_events.",
     "1.3.0", "SQL migration, Edge deploy"),
    ("2026-10-26", "cf38bc0", "Bug Fix", "Account", "Deleting an account left most of its data behind",
     "delete-account called .delete() on tables guarded by prevent_hard_delete(), which raised, and the errors were swallowed, so tasks, ledger, analytics etc. survived. erase_account() (service-role only) now erases every user table under a transaction-local drift.erasure flag, scrubs the profile, and erases a parent's children too. Also revokes the Sign in with Apple token (Apple requires it; needs the APPLE_* secrets). Migration applied 2026-10-26 and verified live.",
     "1.3.0", "SQL migration, Edge deploy"),
    ("2026-10-26", "cf38bc0", "Security", "Privacy", "Children kept out of AI checks and analytics; retention purge",
     "verify-task and evaluate-task reject child accounts, so nothing a child does reaches OpenAI; child analytics are disabled client-side, refused by RLS, and existing rows deleted. purge_expired_data() runs nightly via pg_cron (analytics 13 months, AI usage 90 days, push tokens 9 months, inactive child accounts 18 months). Neutral age gate at sign-up: 13+ for personal, 18+ for parent.",
     "1.3.0", "SQL migration, Edge deploy"),
    ("2026-10-26", "cf38bc0", "Docs", "Privacy", "Privacy policy rewritten to match what the app does",
     "The old policy omitted data the app collects and named a processor it no longer uses. New one lists every data type and provider, a children's section, a retention table, CCPA/GDPR/consumer-health-data rights. Plus SECURITY_PROGRAM.md (the written security program COPPA requires).",
     "1.3.0", "\u2014"),
    # \u2500\u2500 2026-11-10 \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
    # The three rows below went live from a machine whose commits were never
    # pushed. fb6bda1 recorded them on 2026-11-20 from the deployed functions
    # and the live migration history; the dates are the deploy/apply dates.
    ("2026-11-10", "fb6bda1", "Bug Fix", "AI Check", "AI Check failed for everyone after OpenAI retired gpt-4.1-nano",
     "gpt-4.1-nano, the hardcoded default in evaluate-task and verify-task, was shut down on 2026-10-23. Every call returned 404 model_not_found, which verify-task showed as 'Couldn't read that image'. The default is now gpt-5.6-luna, set in _shared/openai.ts. It is a reasoning model, which rejects max_tokens and custom temperature and by default spends its output budget on reasoning, so chatBody() builds the request for whichever family the model belongs to. evaluate-task deployed 2026-11-10, verify-task 2026-11-16.",
     "Server", "Edge deploy"),
    ("2026-11-10", "fb6bda1", "Infra", "Backend", "Hourly health monitor with email alerts",
     "pg_cron calls a health-check edge function every hour at :07, sending a Vault secret that the function checks. It reads health_stats(), which includes the time of the last AI verdict, and emails alerts via Resend. Alert state is kept in ops_alert_state; both the table and the function are service-role only. Migration 20261110000001 applied.",
     "Server", "SQL migration, Edge deploy"),
    # \u2500\u2500 2026-11-16 \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
    ("2026-11-16", "fb6bda1", "Feature", "Billing", "Free plan cut to 1 approved AI check a day",
     "app_config.free_daily_tasks set from 3 to 1 (migration 20261116000001), and verify-task's fallback when it can't read the config is now 1 as well.",
     "Server", "SQL migration, Edge deploy"),
    # \u2500\u2500 2026-11-20 \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
    ("2026-11-20", "259fc4b", "Security", "Family", "Any signed-in user could give themselves unlimited screen time",
     "grant_screen_time() and parent_owns_child() (schema_v13) are security definer and were never revoked. Postgres gives EXECUTE on a new function to PUBLIC, so a kid could call grant_screen_time on their own id over PostgREST and mint any balance, logged as a 'parent_grant'. Both functions are now service-role only (schema_v27). Applied 2026-11-20; checked live that anon and authenticated can no longer execute it and service_role still can.",
     "Server", "SQL migration"),
    ("2026-11-20", "259fc4b", "Security", "Family", "A kid could raise their own balance by writing to their profile",
     "profiles.balance_seconds is self-writable because the app syncs drain there, so a child's client could also write any higher number. A trigger now keeps the old value when a child's own write would raise it. Drains, daily resets, erase_account and parent grants are unaffected, because grants run as the function owner. Tested live in a rolled-back transaction: a child's +600 s write left the balance unchanged.",
     "Server", "SQL migration"),
    ("2026-11-20", "259fc4b", "Security", "Family", "Parent PIN could be brute-forced from the kid's phone",
     "family-pin's verify had no attempt counter, a kid already holds a valid session, and a correct PIN flips their own blocking mode, so all 10,000 four-digit PINs could be tried in a loop. check_family_pin() (schema_v26) now counts wrong guesses under a row lock: 5 wrong locks the PIN for 15 min, doubling each time up to 24 h. Setting a new PIN clears it, and verify now requires the caller to belong to the family. The server side is live; the PIN pad's lockout and tries-left text ships with the next build.",
     "Server", "SQL migration, Edge deploy"),
    ("2026-11-20", "259fc4b", "Bug Fix", "AI Check", "Creating AI-valued tasks used up the proof-check allowance",
     "evaluate-task and verify-task wrote to and counted the same ai_check_usage rows, so a few new tasks hit verify's 5-an-hour limit before any proof was sent. evaluate-task now tags its rows proof_kind = 'evaluate', and each function counts only its own. Evaluate rows carry no verdict, so the free plan's daily approval count is unaffected.",
     "Server", "Edge deploy"),
    ("2026-11-20", "259fc4b", "Bug Fix", "Profile", "Share card always showed 0 tasks and 0 minutes earned",
     "ProfileScreen filtered tasks on a 'completed' column that doesn't exist; the column is 'done' (schema_v3).",
     "1.3.1", "\u2014"),
    ("2026-11-20", "259fc4b", "Bug Fix", "Siri", "Siri task and Drift In shortcuts ignored what was said",
     "'Create a task' opened an empty add sheet without the spoken name, and 'Start a Drift In session' never read driftInMinutes, so it only opened the app. The name now fills in the title, and the minutes set the Drift In length, rounded to the slider's 15-minute steps. Neither saves or starts anything without a tap. Not yet tested on a device.",
     "1.3.1", "\u2014"),
    ("2026-11-20", "259fc4b", "Bug Fix", "Family", "Parent 'Always allow' toggles did nothing",
     "They saved family_members.app_policy.allow, which nothing on the child's phone ever read. iOS only identifies an app by tokens from Apple's picker on the phone being managed, so a name like 'Messages' can't be exempted remotely. The sheet now shows the actual steps instead: Manage app access on the kid's phone, the parent PIN, then the picker.",
     "1.3.1", "\u2014"),
    ("2026-11-20", "259fc4b", "Bug Fix", "Growth", "Invites promised 15 bonus minutes that never arrived",
     "No screen calls applyReferralCode, and the bonus apply_referral_code records in profiles.bonus_minutes is never added to a balance. The share text and the Profile row no longer promise a bonus; the ?ref= link still attributes installs.",
     "1.3.1", "\u2014"),
    ("2026-11-20", "259fc4b", "Chore", "Screen Time", "Steps shortcut payout capped",
     "DriftEarnFromStepsIntent takes its step goal and payout as user-editable Shortcut parameters and could be re-run. Claims are now capped at 15 min, once per local day. The intent isn't in any Xcode target, so this guards a feature that doesn't ship yet.",
     "1.3.1", "\u2014"),

    # ── 2026-12-12 ────────────────────────────────────────────
    ("2026-12-12", "4721d43", "Bug Fix", "AI Check", "Verification asked for photos or video of the minors a user works with",
     "A user whose task was a shift working with kids was told to send a video of them. The capturability pre-flight only knew capturable vs uncapturable, so the task took the photo rubric, and the count rule told the judge a video would settle it. A third class, 'sensitive' (children, students, patients, clients, confidential workplaces), now takes the written-account rubric and accepts non-identifying artefacts, and a PEOPLE'S PRIVACY rule forbids the judge from asking for footage of people on any task.",
     "Server", "Edge deploy"),
    ("2026-12-12", "4721d43", "Bug Fix", "AI Check", "A stale verify-task deploy dropped the evaluate-row exclusion",
     "The Dec 5 deploy of the privacy fix was made from a checkout behind main, so production lost the Nov 20 change that keeps task evaluations out of verify's hourly limit. Redeployed from main plus the fix.",
     "Server", "Edge deploy"),
    ("2026-12-12", "fb85341", "Bug Fix", "Monitor", "False 'verification is failing' and 'gpt-5.6-luna shutting down' alerts",
     "health_stats() counted evaluate-task's rows (verified NULL by design) as AI errors, so three people adding tasks read as an outage; schema_v29 excludes them. The deprecation matcher read the page's replacement column, so luna matched as gpt-4.1-nano's replacement; it now skips columns by header.",
     "Server", "SQL migration, Edge deploy"),
    ("2026-12-12", "fb85341", "Chore", "Growth", "send-outreach moved off gpt-4o-mini (shuts down 2027-01-14)",
     "Now uses DEFAULT_MODEL through chatBody(). Not deployed: the production copy has prompt edits that were never committed, so it has to be reconciled first. The monitor keeps watching gpt-4o-mini until then.",
     "Unreleased", "Edge deploy"),
    ("2026-12-12", "537112e", "Feature", "Free tier", "Free plan: 2 blocked apps, 1 verified task, 1 paying focus session a day",
     "The server already allowed 1 task a day (schema_v25); the app now matches it. Drift In pays screen time for the first collected session each local day on the free plan, so the timer is no longer an unmetered way around the task allowance; later sessions still grow the plant. Plant stages capped at 1–2, terms and site copy updated.",
     "1.3.1", "\u2014"),
    ("2026-12-12", "537112e", "Chore", "i18n", "Translations for the family PIN lockout and app-access copy",
     "Thirteen strings from the Nov 20 family fixes were never added to the translation tables, so they showed in English in every language.",
     "1.3.1", "\u2014"),

    # ── 2026-12-24 ────────────────────────────────────────────
    ("2026-12-24", "d5b66a2", "Feature", "Core loop", "New daily loop: plan two tasks, do the work, take the break you earned",
     "Apps lock at 4am until two tasks are planned (+30 min). Finished work is banked and traded for 15 or 30 minutes. Two tabs, Today and Profile; Friends lives in Profile.",
     "2.0.0", "Native build"),
    ("2026-12-24", "51326eb", "Feature", "Tasks", "Record yourself working and get a timelapse",
     "Main way to prove a task. The video stays on the phone; up to five stills go to the AI check. A plain timer with photo, video or written proof is the fallback. verify-task needs its timelapse rules deployed to judge these properly.",
     "2.0.0", "Native build, Edge deploy"),
    ("2026-12-24", "d5b66a2", "Feature", "Billing", "Personal accounts are free until pricing returns",
     "No limits on tasks or blocked apps. Family is still a paid subscription.",
     "2.0.0", "—"),
    ("2026-12-24", "51326eb", "UI", "Design", "New look: door, sun and hills in green",
     "Replaces the short-lived rocket theme and the orange accents. New icon, launch screen, seamless opening, sign-up and tour, calmer motion, and explanations shown once.",
     "2.0.0", "Native build"),
    ("2026-12-24", "d5b66a2", "Feature", "Onboarding", "One-time update tour for existing accounts",
     "whatsNew.js shows it once per personal account until 2027-01-30.",
     "2.0.0", "—"),
    ("2026-12-24", "51326eb", "Chore", "Cleanup", "Features removed",
     "Lockbox, challenges, bedtime, sleep guard, auto tasks, action plans, lab, share cards, levels, referrals, places and calendar sync. retired.js stops leftover reminders and geofences. Family features kept.",
     "2.0.0", "Native build"),
    ("2026-12-24", "51326eb", "Bug Fix", "Screen Time", "Balance did not go down while using blocked apps",
     "The app re-armed iOS's usage monitor and zeroed its count whenever the balance changed, so usage kept restarting from zero, and checkpoints were 5 or more minutes apart. It now leaves the count alone and sets one-minute checkpoints.",
     "2.0.0", "Native build"),
    ("2026-12-24", "51326eb", "UI", "Performance", "Smoother animations",
     "Memoised everyday screens, transform and opacity only, covered loops stopped, and app mount and first keyboard load kept away from moving animations.",
     "2.0.0", "—"),
    ("2026-12-24", "d5b66a2", "Bug Fix", "Friends", "Accepted friend requests came back",
     "cached() could write back data that had been invalidated while its request was in flight. Fixed in apiGuards.js for all cached data.",
     "2.0.0", "—"),
    ("2026-12-24", "51326eb", "Bug Fix", "Onboarding", "Sign-up email could lose its last letters",
     "Seen twice in testing on first focus. Autocorrect and spell check are now off for the field; the exact cause was not proven.",
     "2.0.0", "—"),
    ("2026-12-25", "—", "Feature", "Friends", "Post timelapses to friends, with a feed",
     "New Friends tab. Posts are visible to accepted friends only, screened before they appear, and can be reported, blocked or deleted. Videos are shrunk to about 2 MB on the phone first.",
     "2.0.0", "Native build, Edge deploy, SQL migration"),
    ("2026-12-25", "—", "Feature", "Friends", "Pacts: two friends stay locked until both finish a task",
     "Invitation lasts 1 hour, a joined pact 4 hours, and either side can leave. Finishing is read from verify-task's own stamp, so it can't be faked.",
     "2.0.0", "Edge deploy, SQL migration"),
    ("2026-12-25", "—", "Bug Fix", "AI Check", "Proof passes when it's relevant to the task",
     "The judge was told to be hard to fool: a photo couldn't prove a count, a setting didn't count, and a written note was refused if a photo was possible. It now asks one question, is this relevant, and doubt is a pass. One fewer AI call per check. A garbled AI reply no longer uses up a try.",
     "2.0.0", "Edge deploy"),
    ("2026-12-25", "—", "Bug Fix", "AI Check", "Written-only proof could pass without being saved",
     "verify-task stored proof_kind 'written', which tasks_proof_kind_check refuses, so verified_at was never set. Hidden until now because written-only proof was nearly always turned down.",
     "2.0.0", "Edge deploy"),
    ("2026-12-25", "—", "Security", "Friends", "Friendships could be forged",
     "The insert policy never checked status, so anyone could write an already-accepted friendship with a stranger. A trigger now owns every status change (schema_v31).",
     "2.0.0", "SQL migration"),
    ("2026-12-25", "—", "Bug Fix", "Friends", "Removing a friend did nothing if you had sent the request",
     "Only the receiver's updates passed the row policy, and the failed one returned no error. Either side can now remove (schema_v31).",
     "2.0.0", "SQL migration"),
    ("2026-12-25", "—", "Feature", "Friends", "Like and comment on friends' posts",
     "Heart and comments under each post. Comments are screened before anyone sees them, can be reported, and the author or the owner of the post can delete them. The owner gets a notification. schema_v32.", "2.0.0", "SQL migration"),
    ("2026-12-25", "—", "Feature", "Profile", "Longest session and lifetime hours",
     "Counted on the server from finished tasks. The time really worked is now stored (tasks.worked_minutes); tasks finished before this count as planned.", "2.0.0", "SQL migration"),
    ("2026-12-25", "—", "Feature", "Recording", "Screen goes black 2 seconds into a recording",
     "Was a dim screen after 15 seconds. Stills come from the camera's own frames, so recording carries on. A tap wakes it for 5 seconds. iOS 27 keeps the clock and battery lit.", "2.0.0", "—"),
    ("2026-12-26", "—", "UI", "Onboarding", "Tour shows posting and the three tabs",
     "New accounts were never told about posting or Friends; only the update tour had one page on it. Both tours now have a page on posting, likes and comments, and one that walks through Today, Friends and Profile.", "2.0.0", "—"),
    ("2026-12-26", "—", "UI", "Friends", "Friends page redesigned",
     "Friends float over the hills in the app's own sky, higher the more they've earned today. Posts are larger, with like and comment on the video and a double tap to like. New empty page.", "2.0.0", "—"),
    ("2026-12-26", "—", "Bug Fix", "Screen Time", "Apps lock again at 4am without opening Drift",
     "iOS's own timer still ran midnight to midnight while the day turns over at 4am. Leftover time locked at midnight with a false \"Time's up\", and time unlocked after midnight had no 4am lock. The native schedule now follows the 4am day on personal accounts, silently. Family stays on midnight.", "2.0.0", "Overnight check on an iPhone"),
    ("2026-12-26", "—", "Bug Fix", "Daily loop", "Finished work can still be proven the next day",
     "Closing the proof sheet after midnight, or passing 4am, left a finished task with no way back to its proof. It now stays on Today until it's proven or deleted.", "2.0.0", "—"),
    ("2026-12-26", "—", "Bug Fix", "Screen Time", "Time used before a lock is counted",
     "Use that iOS reported after a task or the morning lock had started was thrown away instead of charged.", "2.0.0", "—"),
    ("2026-12-26", "—", "Feature", "Friends", "A push when a friend posts",
     "The first post each day tells the poster's friends. Server only.", "2.0.0", "Deploy the posts function after approval"),
]

HEADERS = ["Date", "Commit", "Type", "Area", "Change", "Details", "Release", "Needs"]

# ── Styling ──────────────────────────────────────────────────
FONT = "Arial"
HDR_FILL = PatternFill("solid", fgColor="1F3A2A")
HDR_FONT = Font(name=FONT, bold=True, color="FFFFFF", size=11)
BODY = Font(name=FONT, size=10)
THIN = Side(style="thin", color="D9D9D9")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)

TYPE_FILL = {
    "Bug Fix":  PatternFill("solid", fgColor="FCE4E4"),
    "Feature":  PatternFill("solid", fgColor="E4ECE0"),
    "UI":       PatternFill("solid", fgColor="E8EFF1"),
    "Infra":    PatternFill("solid", fgColor="F1F2EE"),
    "Security": PatternFill("solid", fgColor="FFF2CC"),
    "Chore":    PatternFill("solid", fgColor="F5F5F5"),
    "Docs":     PatternFill("solid", fgColor="F5F5F5"),
}

wb = Workbook()

# ── Sheet 1: Summary ─────────────────────────────────────────
s = wb.active
s.title = "Summary"

s["A1"] = "Drift — Changelog"
s["A1"].font = Font(name=FONT, bold=True, size=16, color="1F3A2A")
s["A2"] = f"Every feature, fix and change shipped. {ROWS[0][0]} – {ROWS[-1][0]}."
s["A2"].font = Font(name=FONT, size=10, italic=True, color="6B7A6E")

s["A4"] = "Total changes"
s["A4"].font = Font(name=FONT, bold=True, size=11)
s["B4"] = f"=COUNTA(Changes!E2:E{len(ROWS) + 1})"
s["B4"].font = Font(name=FONT, bold=True, size=11)

s["A6"] = "By type"
s["A6"].font = Font(name=FONT, bold=True, size=12, color="1F3A2A")
types = ["Feature", "Bug Fix", "UI", "Infra", "Security", "Chore", "Docs"]
s["A7"], s["B7"] = "Type", "Count"
for c in ("A7", "B7"):
    s[c].font = HDR_FONT
    s[c].fill = HDR_FILL
for i, t in enumerate(types, start=8):
    s[f"A{i}"] = t
    s[f"A{i}"].font = BODY
    if t in TYPE_FILL:
        s[f"A{i}"].fill = TYPE_FILL[t]
    s[f"B{i}"] = f'=COUNTIF(Changes!$C$2:$C${len(ROWS) + 1},A{i})'
    s[f"B{i}"].font = BODY

s["D6"] = "By area"
s["D6"].font = Font(name=FONT, bold=True, size=12, color="1F3A2A")
areas = sorted({r[3] for r in ROWS})
s["D7"], s["E7"] = "Area", "Count"
for c in ("D7", "E7"):
    s[c].font = HDR_FONT
    s[c].fill = HDR_FILL
for i, a in enumerate(areas, start=8):
    s[f"D{i}"] = a
    s[f"D{i}"].font = BODY
    s[f"E{i}"] = f'=COUNTIF(Changes!$D$2:$D${len(ROWS) + 1},D{i})'
    s[f"E{i}"].font = BODY

s["G6"] = "By release"
s["G6"].font = Font(name=FONT, bold=True, size=12, color="1F3A2A")
rels = ["1.1.2", "1.1.3", "1.1.4", "1.1.6", "1.1.7", "1.1.8", "1.2.0", "1.3.0", "1.3.1", "2.0.0", "Server", "Unreleased"]
s["G7"], s["H7"] = "Release", "Count"
for c in ("G7", "H7"):
    s[c].font = HDR_FONT
    s[c].fill = HDR_FILL
for i, r in enumerate(rels, start=8):
    s[f"G{i}"] = r
    s[f"G{i}"].font = BODY
    s[f"H{i}"] = f'=COUNTIF(Changes!$G$2:$G${len(ROWS) + 1},G{i})'
    s[f"H{i}"].font = BODY

note_row = 8 + len(areas) + 2
s[f"A{note_row}"] = "Notes"
s[f"A{note_row}"].font = Font(name=FONT, bold=True, size=12, color="1F3A2A")
notes = [
    "1.3.1 is the version live on the App Store; 2.0.0 is the next submission. Everything marked Unreleased is on main but not shipped. Server means live on the backend for every app version, with no build needed.",
    "\"Needs\" says what a change requires beyond a normal JS reload: a native rebuild, an edge-function deploy, or SQL run in Supabase.",
    "Counts on this sheet are formulas over the Changes tab — they update if you edit, add or delete rows there.",
]
for i, n in enumerate(notes, start=note_row + 1):
    s[f"A{i}"] = "• " + n
    s[f"A{i}"].font = Font(name=FONT, size=10, color="4A4A4A")

for col, w in zip("ABCDEFGH", (28, 10, 6, 22, 10, 6, 14, 10)):
    s.column_dimensions[col].width = w

# ── Sheet 2: Changes ─────────────────────────────────────────
d = wb.create_sheet("Changes")
d.append(HEADERS)
for c in range(1, len(HEADERS) + 1):
    cell = d.cell(row=1, column=c)
    cell.font = HDR_FONT
    cell.fill = HDR_FILL
    cell.alignment = Alignment(vertical="center")
    cell.border = BORDER
d.row_dimensions[1].height = 22

for r in ROWS:
    d.append(list(r))

for row in range(2, len(ROWS) + 2):
    typ = d.cell(row=row, column=3).value
    for col in range(1, len(HEADERS) + 1):
        cell = d.cell(row=row, column=col)
        cell.font = BODY
        cell.border = BORDER
        cell.alignment = Alignment(vertical="top", wrap_text=(col in (5, 6)))
    d.cell(row=row, column=3).fill = TYPE_FILL.get(typ, PatternFill())
    d.cell(row=row, column=3).alignment = Alignment(vertical="top", horizontal="center")
    d.cell(row=row, column=2).alignment = Alignment(vertical="top", horizontal="center")
    d.cell(row=row, column=7).alignment = Alignment(vertical="top", horizontal="center")
    needs = d.cell(row=row, column=8)
    needs.alignment = Alignment(vertical="top", horizontal="center")
    if needs.value and needs.value != "—":
        needs.font = Font(name=FONT, size=10, color="B0764E", bold=True)
    rel = d.cell(row=row, column=7)
    if rel.value == "Unreleased":
        rel.font = Font(name=FONT, size=10, color="B0764E")
    d.row_dimensions[row].height = 40

for col, w in zip("ABCDEFGH", (11, 9, 9, 14, 46, 66, 11, 14)):
    d.column_dimensions[col].width = w

d.freeze_panes = "A2"
d.auto_filter.ref = f"A1:H{len(ROWS) + 1}"

# openpyxl writes formulas with no cached value, and LibreOffice isn't
# available here to compute them. This flag makes Excel / Sheets / Numbers
# recalculate everything the moment the file opens, so the summary counts
# are populated for the reader.
wb.calculation.fullCalcOnLoad = True

wb.save(OUT)
print(f"Wrote {OUT} with {len(ROWS)} rows")

# ── Verify the formula criteria actually match the data ──────
from collections import Counter
t, a, r = Counter(x[2] for x in ROWS), Counter(x[3] for x in ROWS), Counter(x[6] for x in ROWS)
print("\nExpected counts (what the formulas should produce):")
print("  Types:   ", dict(t))
print("  Releases:", dict(r))
print("  Areas:   ", len(a), "distinct")
assert sum(t.values()) == len(ROWS) and sum(r.values()) == len(ROWS)
for k in t:
    assert k in ("Feature", "Bug Fix", "UI", "Infra", "Security", "Chore", "Docs"), f"unlisted type {k}"
for k in r:
    assert k in ("1.1.2", "1.1.3", "1.1.4", "1.1.6", "1.1.7", "1.1.8", "1.2.0", "1.3.0", "1.3.1", "2.0.0", "Server", "Unreleased"), f"unlisted release {k}"
print("\nAll type/release values are covered by a summary row - no change is uncounted.")
