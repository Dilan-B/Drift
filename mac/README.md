# Drift for Mac

Native SwiftUI app (macOS 26+, Apple silicon with Apple Intelligence). Same
account, task list, balance and rules as iPhone Drift. Two differences:

- **Verification is automatic.** While a task runs, Apple's on-device model
  (Foundation Models) reads the front window every 30 s: the app, window title,
  browser host and on-screen text (Vision OCR). On-task time accrues only while
  you're active. At 80% of the task's length the model reviews the whole session.
  If it reads as done, `mac-focus` pays out. Nothing it sees leaves the Mac.
- **Off-task blocking.** Your list is always blocked at zero balance. During a
  task the model also flags unrelated apps and sites and blocks them until the
  task ends. "It's for my task" on the shield overrides a wrong call. With
  earned time everything opens, and time in blocked things drains the balance.

## Build

```
brew install xcodegen          # once
cd mac && xcodegen             # generates DriftMac.xcodeproj (gitignored)
open DriftMac.xcodeproj
```

Schemes:

| Scheme | Ships as | Sandbox | Notes |
|---|---|---|---|
| `DriftMac` | Developer ID download from the site | no | Reads browser URLs over Apple Events. Archive uses manual Developer ID signing; notarize before upload. |
| `DriftMac-AppStore` | Mac App Store | yes (`APPSTORE` flag) | No Apple Events. Browser host comes from OCR of the address bar, which is less reliable. |

Both embed `DriftMacFilter`, a content-filter **system extension** for website
blocking. System extensions only activate when the app runs from
`/Applications`.

Unsigned compile check: `xcodebuild -project DriftMac.xcodeproj -scheme DriftMac CODE_SIGNING_ALLOWED=NO build`.

## Account setup (done 2026-12-12)

- App IDs `com.sanghani.drift.mac` (Sign in with Apple, System Extension,
  Network Extensions, In-App Purchase) and `com.sanghani.drift.mac.filter`
  (Network Extensions) are registered on team 3YUK3GTP3T. Developer ID uses the
  `content-filter-provider-systemextension` entitlement value, and the App Store
  uses `content-filter-provider`. The entitlement files are split that way.
- Supabase Auth → Apple client IDs include `com.sanghani.drift.mac`.
- Still to do: Developer ID provisioning profiles for the manual-signed
  Release config, and an App Store Connect app record for the Store build.

Keep builds small: pass `-derivedDataPath build/dd` (gitignored) and
`rm -rf mac/build` when done.

## Server pieces

- `supabase/functions/mac-focus`: `start` writes a server-timed session, and `claim`
  caps on-task seconds at wall time since start, applies the free allowance
  and reward caps, and stamps `tasks.verified_at` (`proof_kind = 'activity'`).
- `schema_v28_mac_focus_sessions.sql` / migration `20261212000001`.

The on-device verdict itself is client-side, so a modified client could fake
*what* it did. It can't fake *how long*, or exceed the caps a photo-verified
task pays.

## Known gaps

- Blocklist is stored on the Mac, not in `blocked_apps`. iPhone's
  `syncBlockedApps()` soft-removes rows it doesn't know, so it must learn to
  skip Mac rows before the lists can share the table.
- Pro AI valuation (`evaluate-task`) isn't called yet; Mac tasks are priced
  with the flat free-tier formula (Pro still gets unlimited tasks/picks).
- Balance sync is last-write-wins with the phone, same as iPhone ↔ server today.
- Family/child accounts are refused by `mac-focus`.
- Strings aren't wrapped in the i18n pipeline yet.
