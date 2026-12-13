import AppKit
import CoreGraphics
import Foundation
import Observation

/// One task being worked on, watched by the on-device model.
///
/// Every `sampleInterval` the front window is read and judged. On-task time
/// accrues only for on-task samples while the user is active (not idle, screen
/// unlocked). Once enough of the task's length is on task, the model looks at
/// the whole session; if it reads as the task done, mac-focus pays out.
@MainActor
@Observable
final class FocusSession {
    enum Phase: Equatable {
        case starting
        case working
        case checking
        case done(credits: Int, message: String)
        case failed(String)
    }

    let task: DriftTask
    private(set) var phase: Phase = .starting
    private(set) var onTaskSeconds = 0
    private(set) var requiredSeconds: Int
    private(set) var lastVerdict: FocusVerdict?
    private(set) var lastCheck: Date?
    private(set) var completionNote: String?

    /// Called with each off-task sample so the app can AI-block its target.
    var onOffTask: ((ActivitySample) -> Void)?
    /// Called after a successful claim with (credits, xp).
    var onCompleted: ((Int, Int) -> Void)?

    static let sampleInterval: TimeInterval = 30
    /// No input for this long counts as away: nothing accrues.
    static let idleThreshold: TimeInterval = 120
    private static let minConfidence = 50

    private let backend: DriftBackend
    private let sensor: ActivitySensor
    private let judge: OnDeviceJudge
    private var sessionId: UUID?
    private var loop: Task<Void, Never>?
    private var activityLog: [String] = []
    private var nextCompletionCheckAt: Int

    init(task: DriftTask, backend: DriftBackend, sensor: ActivitySensor, judge: OnDeviceJudge) {
        self.task = task
        self.backend = backend
        self.sensor = sensor
        self.judge = judge
        let required = Rewards.requiredOnTaskSeconds(minutes: task.minutes)
        self.requiredSeconds = required
        self.nextCompletionCheckAt = required
    }

    var progress: Double { min(1, Double(onTaskSeconds) / Double(max(1, requiredSeconds))) }
    var isActive: Bool { phase == .starting || phase == .working || phase == .checking }

    func start() {
        loop = Task { [weak self] in
            guard let self else { return }
            do {
                let res = try await backend.startFocus(taskId: task.id)
                sessionId = res.sessionId
                requiredSeconds = res.requiredSeconds
                nextCompletionCheckAt = res.requiredSeconds
                phase = .working
            } catch {
                phase = .failed(error.localizedDescription)
                return
            }
            var last = Date.now
            while !Task.isCancelled, isActive {
                try? await Task.sleep(for: .seconds(Self.sampleInterval))
                if Task.isCancelled { return }
                let elapsed = min(Self.sampleInterval * 1.5, Date.now.timeIntervalSince(last))
                last = .now
                await tick(elapsed: Int(elapsed))
            }
        }
    }

    func stop() {
        loop?.cancel()
        loop = nil
        if isActive { phase = .failed("Session ended. Start the task again to keep going.") }
    }

    private func tick(elapsed: Int) async {
        guard phase == .working else { return }
        guard !Self.userIsIdle, !Self.screenIsLocked, let sample = await sensor.fullSample() else { return }
        // Drift itself in front (reading this screen) is neutral: no credit, no block.
        if sample.bundleID == Bundle.main.bundleIdentifier { return }

        do {
            let verdict = try await judge.judge(task: task.title, sample: sample)
            lastVerdict = verdict
            lastCheck = .now
            if verdict.onTask && verdict.confidence >= Self.minConfidence {
                onTaskSeconds += elapsed
                activityLog.append(verdict.activity)
            } else if !verdict.onTask {
                onOffTask?(sample)
            }
        } catch {
            // A refused or failed generation is not evidence either way.
            return
        }

        if onTaskSeconds >= nextCompletionCheckAt { await checkCompletion() }
    }

    private func checkCompletion() async {
        guard let sessionId else { return }
        phase = .checking
        do {
            let verdict = try await judge.judgeCompletion(
                task: task.title, minutes: task.minutes,
                onTaskMinutes: onTaskSeconds / 60, log: activityLog)
            completionNote = verdict.message
            guard verdict.completed else {
                // Not convincing yet: keep watching, look again in five minutes of work.
                nextCompletionCheckAt = onTaskSeconds + 5 * 60
                phase = .working
                return
            }
            let summary = "On-device check: " + verdict.message + " Activity: " + activityLog.suffix(8).joined(separator: "; ")
            let claim = try await backend.claimFocus(sessionId: sessionId, onTaskSeconds: onTaskSeconds, summary: summary)
            phase = .done(credits: claim.credits, message: verdict.message)
            loop?.cancel()
            onCompleted?(claim.credits, claim.xp)
        } catch let BackendError.server(_, code, _, required) where code == "not_enough_focus" {
            // The server's clock disagrees (e.g. the Mac slept): keep going.
            nextCompletionCheckAt = max(onTaskSeconds + 60, required ?? 0)
            phase = .working
        } catch {
            phase = .failed(error.localizedDescription)
            loop?.cancel()
        }
    }

    // MARK: Presence

    static var userIsIdle: Bool {
        let anyEvent = CGEventType(rawValue: ~0)!
        return CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: anyEvent) > idleThreshold
    }

    static var screenIsLocked: Bool {
        guard let info = CGSessionCopyCurrentDictionary() as? [String: Any] else { return false }
        return (info["CGSSessionScreenIsLocked"] as? Bool) ?? false
    }
}
