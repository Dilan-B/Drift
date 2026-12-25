//
// ScreenTimeModule.swift
// Drift — native bridge to Apple Screen Time (FamilyControls + ManagedSettings
// + DeviceActivity). Methods exposed to JS:
//
//   requestAuthorization()              -> "approved" | "denied" | "notDetermined"
//   getAuthorizationStatus()            -> string
//   presentFamilyActivityPicker()       -> { committed, hitLimit } (Apple's picker; free users capped)
//   applyShield()                       -> void
//   clearShield()                       -> void
//   startBalanceMonitoring(seconds:N)   -> void  (iOS-enforced timer)
//   stopBalanceMonitoring()             -> void
//
// The user's selection (apps/categories/web domains) is persisted to the
// shared App Group's UserDefaults, so the DriftMonitor extension can read it
// even when the main app is force-quit.
//
import Foundation
import UIKit
import React

#if canImport(ActivityKit)
import ActivityKit
#endif

#if canImport(FamilyControls) && canImport(ManagedSettings)
import FamilyControls
import ManagedSettings
import DeviceActivity
import SwiftUI
import Combine

// Must match the extension exactly.
let DRIFT_APP_GROUP    = "group.com.sanghani.drift.shared"
let DRIFT_SELECTION_KEY = "drift_family_activity_selection"
let DRIFT_STORE_NAME_RAW = "driftFocus"
let DRIFT_SHARED_BALANCE_SECONDS_KEY = "drift_widget_balance_seconds"
let DRIFT_SHARED_BALANCE_UPDATED_AT_KEY = "drift_widget_balance_updated_at"
let DRIFT_SHARED_LAST_SESSION_TITLE_KEY = "drift_widget_last_session_title"

@available(iOS 16.0, *)
func driftStoreName() -> ManagedSettingsStore.Name { ManagedSettingsStore.Name(DRIFT_STORE_NAME_RAW) }

@available(iOS 16.0, *)
extension DeviceActivityName {
  static let driftBalance = Self("drift.balance")
  static let driftBalanceFailsafe = Self("drift.balance.failsafe")
}

@available(iOS 16.0, *)
extension DeviceActivityEvent.Name {
  static let balanceDepleted = Self("drift.balanceDepleted")
  /// Apple's 15-minute floor, armed only when the balance is shorter than it,
  /// in case iOS declines to deliver the exact-balance event.
  static let balanceBackstop = Self("drift.balanceBackstop")
  static func balanceCheckpoint(_ seconds: Int) -> Self {
    Self("drift.balanceCheckpoint.\(seconds)")
  }
}

@available(iOS 16.0, *)
final class ScreenTimeSelectionStore: ObservableObject {
  static let shared = ScreenTimeSelectionStore()
  private var groupDefaults: UserDefaults? {
    UserDefaults(suiteName: DRIFT_APP_GROUP)
  }

  @Published var selection: FamilyActivitySelection = FamilyActivitySelection() {
    didSet { persist() }
  }

  init() { load() }

  private func load() {
    guard let data = groupDefaults?.data(forKey: DRIFT_SELECTION_KEY),
          let decoded = try? JSONDecoder().decode(FamilyActivitySelection.self, from: data)
    else { return }
    selection = decoded
  }

  private func persist() {
    if let data = try? JSONEncoder().encode(selection) {
      groupDefaults?.set(data, forKey: DRIFT_SELECTION_KEY)
    }
  }
}

/// How many apps + categories + websites a free user may block. Mirrors
/// FREE_BLOCK_LIMIT in freeTier.js — change both together.
let DRIFT_FREE_BLOCK_LIMIT = 2

/// The picker edits a DRAFT and only writes it to the store on Done.
///
/// It used to bind straight to the store, so every tap was saved the moment it
/// was made. That cannot enforce a cap: Apple's picker has no selection limit,
/// so a free user's fourth app would already be persisted (and shielded by the
/// extension) before anything could object. With a draft, Done is simply
/// unavailable while the draft is over the limit, and Cancel keeps whatever
/// was saved before.
///
/// Apple only lets us count tokens, never name them, so the cap counts each
/// app, category and website as one pick.
@available(iOS 16.0, *)
struct FamilyPickerView: View {
  /// nil = no cap (Pro).
  let limit: Int?
  /// committed: Done was tapped. hitLimit: the draft went over the cap at
  /// some point, so JS can offer Pro on the way out.
  var onFinish: (_ committed: Bool, _ hitLimit: Bool) -> Void

  @State private var draft: FamilyActivitySelection
  @State private var hitLimit = false

  init(limit: Int?, onFinish: @escaping (Bool, Bool) -> Void) {
    self.limit = limit
    self.onFinish = onFinish
    _draft = State(initialValue: ScreenTimeSelectionStore.shared.selection)
  }

  private var count: Int {
    draft.applicationTokens.count + draft.categoryTokens.count + draft.webDomainTokens.count
  }
  private var overLimit: Bool { limit.map { count > $0 } ?? false }

  var body: some View {
    NavigationView {
      VStack(spacing: 0) {
        FamilyActivityPicker(selection: $draft)
        if let limit = limit {
          Text(overLimit
               ? "The free plan blocks up to \(limit). Remove \(count - limit) to save, or go Pro to block everything."
               : "Free plan: \(count) of \(limit) picked.")
            .font(.footnote)
            .foregroundColor(overLimit ? .red : .secondary)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
        }
      }
      .onChange(of: count) { _ in if overLimit { hitLimit = true } }
      .navigationTitle("Apps to block")
      .navigationBarItems(
        leading: Button("Cancel") { onFinish(false, hitLimit) },
        trailing: Button("Done") {
          ScreenTimeSelectionStore.shared.selection = draft
          onFinish(true, hitLimit)
        }
        .disabled(overLimit)
      )
    }
  }
}
#endif

@objc(ScreenTimeModule)
class ScreenTimeModule: NSObject {

  @objc static func requiresMainQueueSetup() -> Bool { return true }

  @objc func constantsToExport() -> [AnyHashable: Any]! {
    return ["available": isAvailable()]
  }

  private func isAvailable() -> Bool {
    if #available(iOS 16.0, *) {
      #if canImport(FamilyControls)
      return true
      #else
      return false
      #endif
    }
    return false
  }

  // ── Authorization ───────────────────────────────────────────
  @objc(requestAuthorization:rejecter:)
  func requestAuthorization(_ resolve: @escaping RCTPromiseResolveBlock,
                            rejecter reject: @escaping RCTPromiseRejectBlock) {
    #if canImport(FamilyControls)
    if #available(iOS 16.0, *) {
      Task {
        do {
          try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
          resolve(statusString(AuthorizationCenter.shared.authorizationStatus))
        } catch {
          reject("auth_error", error.localizedDescription, error)
        }
      }
      return
    }
    #endif
    reject("unavailable", "Screen Time API requires iOS 16+", nil)
  }

  @objc(getAuthorizationStatus:rejecter:)
  func getAuthorizationStatus(_ resolve: RCTPromiseResolveBlock,
                              rejecter reject: RCTPromiseRejectBlock) {
    #if canImport(FamilyControls)
    if #available(iOS 16.0, *) {
      resolve(statusString(AuthorizationCenter.shared.authorizationStatus))
      return
    }
    #endif
    resolve("unavailable")
  }

  // ── Picker ──────────────────────────────────────────────────
  @objc(presentFamilyActivityPicker:rejecter:)
  func presentFamilyActivityPicker(_ resolve: @escaping RCTPromiseResolveBlock,
                                   rejecter reject: @escaping RCTPromiseRejectBlock) {
    #if canImport(FamilyControls)
    if #available(iOS 16.0, *) {
      DispatchQueue.main.async {
        guard let root = Self.topViewController() else {
          reject("no_vc", "No root view controller", nil); return
        }
        // Free vs Pro comes from the flag JS writes through setProStatus — the
        // same one the DriftMonitor extension reads.
        let isPro = UserDefaults(suiteName: DRIFT_APP_GROUP)?.bool(forKey: "drift_pro_access") ?? false
        let host = UIHostingController(rootView: FamilyPickerView(
          limit: isPro ? nil : DRIFT_FREE_BLOCK_LIMIT,
          onFinish: { committed, hitLimit in
            root.dismiss(animated: true) {
              resolve(["committed": committed, "hitLimit": hitLimit])
            }
          }
        ))
        host.modalPresentationStyle = .formSheet
        // Swipe-to-dismiss would leave the draft unsaved AND this promise
        // unresolved; Done and Cancel are the only ways out.
        host.isModalInPresentation = true
        root.present(host, animated: true, completion: nil)
      }
      return
    }
    #endif
    reject("unavailable", "Screen Time API requires iOS 16+", nil)
  }

  // ── Shield apply / clear ────────────────────────────────────
  @objc(applyShield:rejecter:)
  func applyShield(_ resolve: RCTPromiseResolveBlock,
                   rejecter reject: RCTPromiseRejectBlock) {
    #if canImport(FamilyControls) && canImport(ManagedSettings)
    if #available(iOS 16.0, *) {
      let selection = ScreenTimeSelectionStore.shared.selection
      let store = ManagedSettingsStore(named: driftStoreName())
      store.shield.applications = selection.applicationTokens.isEmpty
        ? nil : selection.applicationTokens
      store.shield.applicationCategories = selection.categoryTokens.isEmpty
        ? nil : .specific(selection.categoryTokens)
      store.shield.webDomains = selection.webDomainTokens.isEmpty
        ? nil : selection.webDomainTokens
      resolve(nil)
      return
    }
    #endif
    reject("unavailable", "Screen Time API requires iOS 16+", nil)
  }

  @objc(applyShieldCategories:rejecter:)
  func applyShieldCategories(_ resolve: RCTPromiseResolveBlock,
                             rejecter reject: RCTPromiseRejectBlock) {
    #if canImport(FamilyControls) && canImport(ManagedSettings)
    if #available(iOS 16.0, *) {
      let store = ManagedSettingsStore(named: driftStoreName())
      // Block social + entertainment categories (free tier)
      // Also apply any user-picked apps on top
      let selection = ScreenTimeSelectionStore.shared.selection
      store.shield.applications = selection.applicationTokens.isEmpty
        ? nil : selection.applicationTokens
      // Free tier: block ALL app categories. The user's specific picks
      // are applied on top. Messages, Phone, and system apps are excluded
      // by iOS automatically (Apple never shields essential system apps).
      store.shield.applicationCategories = .all(except: Set())
      store.shield.webDomains = selection.webDomainTokens.isEmpty
        ? nil : selection.webDomainTokens
      resolve(nil)
      return
    }
    #endif
    reject("unavailable", "Screen Time API requires iOS 16+", nil)
  }

  @objc(clearShield:rejecter:)
  func clearShield(_ resolve: RCTPromiseResolveBlock,
                   rejecter reject: RCTPromiseRejectBlock) {
    #if canImport(ManagedSettings)
    if #available(iOS 16.0, *) {
      let store = ManagedSettingsStore(named: driftStoreName())
      store.shield.applications = nil
      store.shield.applicationCategories = nil
      store.shield.webDomains = nil
      resolve(nil)
      return
    }
    #endif
    resolve(nil)
  }

  // ── DeviceActivityMonitor: iOS-enforced balance timer ───────
  // Tell iOS to count usage of the user's selected apps. After `minutes` of
  // usage, the extension fires and re-applies the shield. This works even
  // when Drift is force-quit.
  @objc(startBalanceMonitoring:resolver:rejecter:)
  func startBalanceMonitoring(_ seconds: NSNumber,
                              resolver resolve: RCTPromiseResolveBlock,
                              rejecter reject: RCTPromiseRejectBlock) {
    #if canImport(DeviceActivity) && canImport(FamilyControls)
    if #available(iOS 16.0, *) {
      let selection = ScreenTimeSelectionStore.shared.selection
      let appCount = selection.applicationTokens.count
      let catCount = selection.categoryTokens.count
      let webCount = selection.webDomainTokens.count
      if appCount == 0 && catCount == 0 && webCount == 0 {
        reject("no_selection", "No apps selected. Pick apps to block first.", nil)
        return
      }

      // Daily schedule: midnight → 11:59pm, repeating.
      let schedule = DeviceActivitySchedule(
        intervalStart: DateComponents(hour: 0,  minute: 0),
        intervalEnd:   DateComponents(hour: 23, minute: 59),
        repeats: true
      )

      // IMPORTANT — Apple constraint: DeviceActivityEvent thresholds below
      // ~15 minutes are NOT delivered by iOS. A second-level threshold
      // (the old `DateComponents(second: 5)`) never fired, which is why the
      // extension never woke and nothing was enforced when Drift was closed.
      //
      // We arm one usage event at the user's exact balance. Every event here
      // counts BLOCKED-APP USAGE only — never wall-clock time — so a locked
      // phone or time in unblocked apps never spends the balance.
      let totalSec = max(60, seconds.intValue)
      let APPLE_MIN_THRESHOLD_MIN = 15
      let APPLE_MIN_THRESHOLD_SEC = APPLE_MIN_THRESHOLD_MIN * 60

      // Arm depletion at the REAL balance, not at Apple's documented floor.
      //
      // This used to be max(15min, balance), so a 5-minute balance did not
      // shield until FIFTEEN minutes of blocked-app use — ten free minutes,
      // and the user only saw a shield when they reopened Drift and JS
      // noticed. That is the reported bypass: stay inside the blocked app and
      // nothing stops you.
      //
      // There used to be a one-shot wall-clock failsafe for short balances. It
      // shielded at "armed time + balance" and marked the WHOLE balance spent
      // whether or not a blocked app had been opened — time drained while the
      // phone sat locked. It is no longer armed; the usage backstop below
      // covers the same case without charging idle time.
      //
      // Sub-15-minute EVENT thresholds are a different thing from sub-15-minute
      // SCHEDULES, and the checkpoint events below have been armed at 5-minute
      // steps without startMonitoring throwing. Whether iOS DELIVERS them is
      // still unproven, so a backstop at Apple's floor is armed alongside for
      // short balances: if the exact event is delivered we shield on time, and
      // if it is silently dropped we land on exactly the old behaviour. The
      // depletion handler stops monitoring on the first fire, so whichever
      // arrives first wins and the other is discarded.
      let thresholdSec = totalSec
      let thresholdMin = Int(ceil(Double(totalSec) / 60.0))
      let threshold = DateComponents(minute: thresholdSec / 60, second: thresholdSec % 60)
      let needsBackstop = totalSec < APPLE_MIN_THRESHOLD_SEC

      // ── Checkpoint cadence ────────────────────────────────────
      // Checkpoints do double duty: they record consumed usage, and they are
      // the ONLY moment iOS tells us the user is mid-session on a blocked app
      // (DriftMonitor turns that signal into the "still the move?" nudge). More
      // checkpoints therefore means more chances to intervene.
      //
      // Apple documents a ~15-minute floor for threshold delivery. That floor is
      // believed to apply to schedule intervals rather than event thresholds,
      // but that is UNVERIFIED — so treat the finer cadence as an experiment,
      // not a guarantee. Every 15-minute mark is still a multiple of the 5-minute
      // step, so if iOS silently drops the sub-15 events we land back on exactly
      // the previous behaviour and lose nothing.
      //
      // HARD CAP on the event count. startMonitoring throws once an activity has
      // too many events, and the catch below stops BOTH monitors — leaving the
      // user with no background enforcement whatsoever. Spacing widens for large
      // balances so the count can never grow unbounded: a 4-hour balance gets
      // 15-minute spacing, not 48 events.
      // One slot is reserved for .balanceDepleted, and another for the backstop
      // when there is one. startMonitoring throws if an activity carries too
      // many events, and that throw tears down BOTH monitors — leaving no
      // background enforcement at all.
      let MAX_CHECKPOINTS = needsBackstop ? 14 : 15
      let NUDGE_STEP_SEC  = 300
      var stepSec = NUDGE_STEP_SEC
      if totalSec > NUDGE_STEP_SEC * MAX_CHECKPOINTS {
        // Round up to a whole minute so thresholds stay clean.
        stepSec = Int(ceil(Double(totalSec) / Double(MAX_CHECKPOINTS) / 60.0)) * 60
      }
      stepSec = max(60, stepSec)

      var events: [DeviceActivityEvent.Name: DeviceActivityEvent] = [:]
      var checkpointSec = stepSec
      while checkpointSec < totalSec && events.count < MAX_CHECKPOINTS {
        events[.balanceCheckpoint(checkpointSec)] = DeviceActivityEvent(
          applications: selection.applicationTokens,
          categories:   selection.categoryTokens,
          webDomains:   selection.webDomainTokens,
          threshold:    DateComponents(minute: checkpointSec / 60, second: checkpointSec % 60)
        )
        checkpointSec += stepSec
      }
      events[.balanceDepleted] = DeviceActivityEvent(
        applications: selection.applicationTokens,
        categories:   selection.categoryTokens,
        webDomains:   selection.webDomainTokens,
        threshold:    threshold
      )
      if needsBackstop {
        // Named, not a checkpoint: DriftMonitor treats every non-checkpoint
        // event as depletion, so this shields without an extension change.
        events[.balanceBackstop] = DeviceActivityEvent(
          applications: selection.applicationTokens,
          categories:   selection.categoryTokens,
          webDomains:   selection.webDomainTokens,
          threshold:    DateComponents(minute: APPLE_MIN_THRESHOLD_MIN)
        )
      }

      let center = DeviceActivityCenter()
      // Always stop any existing monitor before restarting — DeviceActivity
      // doesn't replace events automatically.
      center.stopMonitoring([.driftBalance, .driftBalanceFailsafe])
      do {
        let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
        defaults?.set(Self.localDayKey(), forKey: "drift_balance_armed_day")
        defaults?.set(totalSec, forKey: "drift_balance_armed_seconds")
        defaults?.set(thresholdMin, forKey: "drift_balance_threshold_min")
        defaults?.set(thresholdSec, forKey: "drift_balance_threshold_seconds")
        // Stays false so a .driftBalanceFailsafe interval armed by an older
        // build can never charge the balance (DriftMonitor checks this flag).
        defaults?.set(false, forKey: "drift_balance_failsafe_active")
        defaults?.removeObject(forKey: "drift_balance_failsafe_deadline")
        defaults?.set(0, forKey: "drift_usage_consumed_total_seconds")
        defaults?.set(0, forKey: "drift_usage_reported_seconds")
        defaults?.set(0, forKey: "drift_usage_consumed_seconds")
        // Keep chunk for diagnostics only; the extension no longer re-arms
        // at sub-minute granularity (impossible on iOS).
        defaults?.set(thresholdSec, forKey: "drift_balance_chunk_size")
        // Diagnostics: compare against fireCount to learn empirically whether
        // iOS is actually delivering the sub-15-minute checkpoints.
        defaults?.set(stepSec, forKey: "drift_checkpoint_step_seconds")
        defaults?.set(events.count, forKey: "drift_checkpoint_count")
        try center.startMonitoring(
          .driftBalance,
          during: schedule,
          events: events
        )
        resolve(nil)
      } catch {
        center.stopMonitoring([.driftBalance, .driftBalanceFailsafe])
        UserDefaults(suiteName: DRIFT_APP_GROUP)?.set(false, forKey: "drift_balance_failsafe_active")
        reject("schedule_error", error.localizedDescription, error)
      }
      return
    }
    #endif
    reject("unavailable", "DeviceActivity requires iOS 16+", nil)
  }

  @objc(stopBalanceMonitoring:rejecter:)
  func stopBalanceMonitoring(_ resolve: RCTPromiseResolveBlock,
                             rejecter reject: RCTPromiseRejectBlock) {
    #if canImport(DeviceActivity)
    if #available(iOS 16.0, *) {
      DeviceActivityCenter().stopMonitoring([.driftBalance, .driftBalanceFailsafe])
      let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
      defaults?.removeObject(forKey: "drift_balance_armed_day")
      defaults?.removeObject(forKey: "drift_balance_armed_seconds")
      defaults?.removeObject(forKey: "drift_balance_threshold_seconds")
      defaults?.set(false, forKey: "drift_balance_failsafe_active")
      defaults?.removeObject(forKey: "drift_balance_failsafe_deadline")
      resolve(nil)
      return
    }
    #endif
    resolve(nil)
  }

  // Returns how many seconds of blocked-app usage iOS has counted since arming,
  // then resets the counter (so JS doesn't double-count on next foreground).
  @objc(consumeUsedSeconds:rejecter:)
  func consumeUsedSeconds(_ resolve: RCTPromiseResolveBlock,
                          rejecter reject: RCTPromiseRejectBlock) {
    let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
    let total = max(
      defaults?.integer(forKey: "drift_usage_consumed_total_seconds") ?? 0,
      defaults?.integer(forKey: "drift_usage_consumed_seconds") ?? 0
    )
    let reported = defaults?.integer(forKey: "drift_usage_reported_seconds") ?? 0
    let delta = max(0, total - reported)
    if delta > 0 {
      defaults?.set(total, forKey: "drift_usage_reported_seconds")
      defaults?.set(0, forKey: "drift_usage_consumed_seconds")
    }
    resolve(delta)
  }

  // Returns true if the DriftMonitor extension fired its threshold callback
  // (meaning iOS already drained the user's balance to zero while Drift was
  // closed). Also clears the flag.
  @objc(consumeDepletedFlag:rejecter:)
  func consumeDepletedFlag(_ resolve: RCTPromiseResolveBlock,
                           rejecter reject: RCTPromiseRejectBlock) {
    let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
    let depleted = defaults?.bool(forKey: "drift_balance_depleted") ?? false
    if depleted { defaults?.set(false, forKey: "drift_balance_depleted") }
    resolve(depleted)
  }

  @objc(updateSharedBalance:resolver:rejecter:)
  func updateSharedBalance(_ seconds: NSNumber,
                           resolver resolve: RCTPromiseResolveBlock,
                           rejecter reject: RCTPromiseRejectBlock) {
    guard let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP) else {
      reject("app_group_unavailable", "Shared App Group storage is unavailable.", nil)
      return
    }
    defaults.set(max(0, seconds.intValue), forKey: DRIFT_SHARED_BALANCE_SECONDS_KEY)
    defaults.set(Date().timeIntervalSince1970, forKey: DRIFT_SHARED_BALANCE_UPDATED_AT_KEY)
    resolve(nil)
  }

  @objc(setProStatus:resolver:rejecter:)
  func setProStatus(_ isPro: Bool,
                    resolver resolve: RCTPromiseResolveBlock,
                    rejecter reject: RCTPromiseRejectBlock) {
    let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
    defaults?.set(isPro, forKey: "drift_pro_access")
    resolve(nil)
  }

  // Mirrors the in-app theme toggle into the App Group so the DriftShield
  // extension can render the block screen in the same light/dark theme the
  // user chose inside Drift.
  @objc(setAppearance:resolver:rejecter:)
  func setAppearance(_ isDark: Bool,
                     resolver resolve: RCTPromiseResolveBlock,
                     rejecter reject: RCTPromiseRejectBlock) {
    let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
    defaults?.set(isDark, forKey: "drift_dark_mode")
    resolve(nil)
  }

  /// The last day the user planned (dayPlanRules.js planDayKey), so the shield
  /// can say "plan your day" in the morning without Drift running. An empty
  /// string removes it: family accounts have no morning plan.
  @objc(setPlannedDay:resolver:rejecter:)
  func setPlannedDay(_ day: String,
                     resolver resolve: RCTPromiseResolveBlock,
                     rejecter reject: RCTPromiseRejectBlock) {
    let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
    if day.isEmpty { defaults?.removeObject(forKey: "drift_planned_day") }
    else { defaults?.set(day, forKey: "drift_planned_day") }
    resolve(nil)
  }

  /// Mirror the in-app language into the App Group so the shield, the
  /// DriftMonitor notifications and the widgets use it (they can't see JS).
  @objc(setLanguage:resolver:rejecter:)
  func setLanguage(_ code: String,
                   resolver resolve: RCTPromiseResolveBlock,
                   rejecter reject: RCTPromiseRejectBlock) {
    let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
    defaults?.set(code, forKey: "drift_language")
    resolve(nil)
  }

  /// Reload the JS bundle after a language change, so module-level copy is
  /// re-evaluated in the new language. RCTTriggerReloadCommandListeners is the
  /// same path the dev menu's Reload uses and works in release builds.
  @objc(reloadApp:rejecter:)
  func reloadApp(_ resolve: @escaping RCTPromiseResolveBlock,
                 rejecter reject: RCTPromiseRejectBlock) {
    resolve(nil)
    DispatchQueue.main.async {
      RCTTriggerReloadCommandListeners("language change")
    }
  }

  @objc(consumePendingHealthEarn:rejecter:)
  func consumePendingHealthEarn(_ resolve: RCTPromiseResolveBlock,
                                rejecter reject: RCTPromiseRejectBlock) {
    guard let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP) else {
      resolve(0)
      return
    }
    let seconds = max(0, defaults.integer(forKey: "drift_health_earn_pending_seconds"))
    if seconds > 0 {
      defaults.removeObject(forKey: "drift_health_earn_pending_seconds")
      defaults.removeObject(forKey: "drift_health_earn_updated_at")
    }
    resolve(seconds)
  }

  @objc(startDriftInLiveActivity:heading:seconds:resolver:rejecter:)
  func startDriftInLiveActivity(_ title: NSString,
                                heading: NSString,
                                seconds: NSNumber,
                                resolver resolve: @escaping RCTPromiseResolveBlock,
                                rejecter reject: @escaping RCTPromiseRejectBlock) {
    #if canImport(ActivityKit)
    if #available(iOS 16.1, *) {
      guard ActivityAuthorizationInfo().areActivitiesEnabled else {
        resolve(["started": false, "reason": "disabled"])
        return
      }
      Task {
        do {
          for activity in Activity<DriftInActivityAttributes>.activities {
            let finalState = DriftInActivityAttributes.ContentState(
              remainingSeconds: 0,
              isComplete: true
            )
            await activity.end(using: finalState, dismissalPolicy: .immediate)
          }
          let duration = max(60, seconds.intValue)
          let safeTitle = String(title).trimmingCharacters(in: .whitespacesAndNewlines)
          let head = String(heading).trimmingCharacters(in: .whitespacesAndNewlines)
          let attributes = DriftInActivityAttributes(
            taskTitle: safeTitle.isEmpty ? "Drift In" : String(safeTitle.prefix(64)),
            totalSeconds: duration,
            heading: head.isEmpty ? nil : head
          )
          let state = DriftInActivityAttributes.ContentState(
            remainingSeconds: duration,
            isComplete: false,
            endsAt: Date().addingTimeInterval(TimeInterval(duration))
          )
          _ = try Activity.request(
            attributes: attributes,
            contentState: state,
            pushType: nil
          )
          UserDefaults(suiteName: DRIFT_APP_GROUP)?
            .set(attributes.taskTitle, forKey: DRIFT_SHARED_LAST_SESSION_TITLE_KEY)
          resolve(["started": true])
        } catch {
          reject("live_activity_error", error.localizedDescription, error)
        }
      }
      return
    }
    #endif
    resolve(["started": false, "reason": "unavailable"])
  }

  @objc(updateDriftInLiveActivity:resolver:rejecter:)
  func updateDriftInLiveActivity(_ seconds: NSNumber,
                                 resolver resolve: @escaping RCTPromiseResolveBlock,
                                 rejecter reject: @escaping RCTPromiseRejectBlock) {
    #if canImport(ActivityKit)
    if #available(iOS 16.1, *) {
      Task {
        let remaining = max(0, seconds.intValue)
        let state = DriftInActivityAttributes.ContentState(
          remainingSeconds: remaining,
          isComplete: remaining == 0,
          endsAt: Date().addingTimeInterval(TimeInterval(remaining))
        )
        for activity in Activity<DriftInActivityAttributes>.activities {
          await activity.update(using: state)
        }
        resolve(nil)
      }
      return
    }
    #endif
    resolve(nil)
  }

  @objc(endDriftInLiveActivity:rejecter:)
  func endDriftInLiveActivity(_ resolve: @escaping RCTPromiseResolveBlock,
                              rejecter reject: @escaping RCTPromiseRejectBlock) {
    #if canImport(ActivityKit)
    if #available(iOS 16.1, *) {
      Task {
        for activity in Activity<DriftInActivityAttributes>.activities {
          let state = DriftInActivityAttributes.ContentState(
            remainingSeconds: 0,
            isComplete: true
          )
          await activity.end(using: state, dismissalPolicy: .after(Date().addingTimeInterval(60)))
        }
        resolve(nil)
      }
      return
    }
    #endif
    resolve(nil)
  }

  // ── Siri / App Intents handoff ──────────────────────────────
  @objc(consumePendingSiriTask:rejecter:)
  func consumePendingSiriTask(_ resolve: RCTPromiseResolveBlock,
                              rejecter reject: RCTPromiseRejectBlock) {
    let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
    var result: [String: Any] = [:]
    if let taskName = defaults?.string(forKey: "drift_siri_pending_task"), !taskName.isEmpty {
      result["taskName"] = taskName
      defaults?.removeObject(forKey: "drift_siri_pending_task")
    }
    if let driftInMins = defaults?.object(forKey: "drift_siri_start_driftin") as? Int, driftInMins > 0 {
      result["driftInMinutes"] = driftInMins
      defaults?.removeObject(forKey: "drift_siri_start_driftin")
    }
    resolve(result)
  }

  // Diagnostics — read every state we care about so we can debug why the
  // extension isn't firing on a given device.
  @objc(getDiagnostics:rejecter:)
  func getDiagnostics(_ resolve: RCTPromiseResolveBlock,
                      rejecter reject: RCTPromiseRejectBlock) {
    let defaults = UserDefaults(suiteName: DRIFT_APP_GROUP)
    var info: [String: Any] = [:]
    info["appGroupAvailable"]  = defaults != nil
    info["selectionStored"]    = (defaults?.data(forKey: DRIFT_SELECTION_KEY)?.count ?? 0) > 0
    info["selectionBytes"]     = defaults?.data(forKey: DRIFT_SELECTION_KEY)?.count ?? 0
    info["intervalStartAt"]    = defaults?.double(forKey: "drift_interval_start_at") ?? 0
    info["lastFiredAt"]        = defaults?.double(forKey: "drift_last_fired_at") ?? 0
    info["fireCount"]          = defaults?.integer(forKey: "drift_fire_count") ?? 0
    info["depletedFlag"]       = defaults?.bool(forKey: "drift_balance_depleted") ?? false
    info["thresholdSeconds"]   = defaults?.integer(forKey: "drift_balance_threshold_seconds") ?? 0
    info["consumedTotalSeconds"] = defaults?.integer(forKey: "drift_usage_consumed_total_seconds") ?? 0
    info["reportedSeconds"]    = defaults?.integer(forKey: "drift_usage_reported_seconds") ?? 0
    info["failsafeActive"]     = defaults?.bool(forKey: "drift_balance_failsafe_active") ?? false
    // The sub-15-minute experiment: compare fireCount against checkpointCount.
    // Apple documents a 15-minute floor for threshold delivery, and it is
    // unproven whether that applies to event thresholds or only to schedules.
    // If fireCount climbs past 1 while checkpointStepSeconds is 300, iOS is
    // delivering them and the exact-balance depletion event is landing on time.
    info["checkpointCount"]       = defaults?.integer(forKey: "drift_checkpoint_count") ?? 0
    info["checkpointStepSeconds"] = defaults?.integer(forKey: "drift_checkpoint_step_seconds") ?? 0
    info["armedSeconds"]          = defaults?.integer(forKey: "drift_balance_armed_seconds") ?? 0
    info["failsafeDeadline"]   = defaults?.double(forKey: "drift_balance_failsafe_deadline") ?? 0

    #if canImport(FamilyControls)
    if #available(iOS 16.0, *) {
      info["authStatus"] = statusString(AuthorizationCenter.shared.authorizationStatus)
      let sel = ScreenTimeSelectionStore.shared.selection
      info["pickedAppCount"]      = sel.applicationTokens.count
      info["pickedCategoryCount"] = sel.categoryTokens.count
      info["pickedWebCount"]      = sel.webDomainTokens.count
    }
    #endif
    #if canImport(DeviceActivity)
    if #available(iOS 16.0, *) {
      let activeNames = DeviceActivityCenter().activities.map { $0.rawValue }
      info["activeMonitors"] = activeNames
    }
    #endif
    resolve(info)
  }

  // ── Helpers ─────────────────────────────────────────────────
  #if canImport(FamilyControls)
  @available(iOS 16.0, *)
  private func statusString(_ status: AuthorizationStatus) -> String {
    switch status {
    case .approved:      return "approved"
    case .denied:        return "denied"
    case .notDetermined: return "notDetermined"
    @unknown default:    return "unknown"
    }
  }
  #endif

  private static func localDayKey(_ date: Date = Date()) -> String {
    let formatter = DateFormatter()
    formatter.calendar = Calendar.current
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone.current
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: date)
  }

  private static func topViewController(_ base: UIViewController? =
    UIApplication.shared.connectedScenes
      .compactMap { ($0 as? UIWindowScene)?.keyWindow }
      .first?.rootViewController) -> UIViewController? {
    if let nav = base as? UINavigationController { return topViewController(nav.visibleViewController) }
    if let tab = base as? UITabBarController, let sel = tab.selectedViewController {
      return topViewController(sel)
    }
    if let presented = base?.presentedViewController { return topViewController(presented) }
    return base
  }
}

