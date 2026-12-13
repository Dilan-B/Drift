import AppKit
import Foundation
import Observation
import Supabase

/// App state and the gatekeeper: what is blocked, when, and the balance.
///
/// The rule is Drift's: anything on your list (or flagged off-task by the
/// on-device model during a task) is blocked while your balance is zero. With
/// earned time, it opens, and time in it drains the balance second by second,
/// like the iPhone's usage-only drain. There is no wall-clock drain.
@MainActor
@Observable
final class AppModel {
    enum AuthState { case loading, signedOut, signedIn }

    private(set) var auth: AuthState = .loading
    private(set) var tasks: [DriftTask] = []
    private(set) var balanceSeconds = 0
    private(set) var totalXp = 0
    private(set) var isPro = false
    private(set) var freeDailyTasks = FreeTier.fallbackDailyTasks
    private(set) var blocklist: [BlockItem] = []
    /// Targets the model flagged during the current task. Cleared when it ends.
    private(set) var aiBlocked: [BlockItem] = []
    private(set) var focus: FocusSession?
    var errorMessage: String?

    let backend = DriftBackend.shared
    let sensor = ActivitySensor()
    let judge = OnDeviceJudge()
    let webFilter = WebFilterController()
    private let shield = ShieldController()

    /// Targets the user cleared for the current task ("this is for my task").
    private var allowedForTask: Set<String> = []
    private var relevanceCache: [String: Bool] = [:]
    private var currentHost: String?
    private var pendingDrainSeconds = 0
    private var gateTimer: Timer?
    private var lastServerSync = Date.distantPast
    private var lastHostRead = Date.distantPast
    /// The site whose tab is being redirected to the block page right now.
    private var redirectingHost: String?
    private var observers: [NSObjectProtocol] = []

    var judgeAvailability: OnDeviceJudge.Availability { OnDeviceJudge.availability }
    var tasksDoneToday: Int { tasks.filter(\.done).count }
    var freeTasksLeft: Int? { isPro ? nil : max(0, freeDailyTasks - tasksDoneToday) }
    /// Any permission still missing (Apple Intelligence, Screen Recording, filter).
    var needsSetup: Bool {
        (judgeAvailability != .available && OnDeviceJudge.deviceEligible) || !ActivitySensor.hasScreenAccess || webFilter.state != .ready
            || browserAccessMissing
    }

    /// Download build: the default browser is open and Drift may not drive it.
    var browserAccessMissing: Bool {
        guard !AppConfig.isAppStore, let id = BrowserAccess.defaultBrowser else { return false }
        let p = BrowserAccess.permission(for: id)
        return p == .notAsked || p == .denied
    }
    var canAddBlockItem: Bool { isPro || blocklist.count < FreeTier.blockLimit }

    init() {
        webFilter.onReady = { [weak self] in Task { await self?.pushFilterRules() } }
        Task { await bootstrap() }
    }

    // MARK: Session

    private func bootstrap() async {
        for await (event, stored) in backend.client.auth.authStateChanges {
            var session = stored
            // The initial session is whatever was stored, possibly expired:
            // refresh it, or treat the user as signed out.
            if event == .initialSession, let s = stored, s.isExpired {
                session = try? await backend.client.auth.refreshSession()
            }
            if session != nil, auth != .signedIn {
                auth = .signedIn
                await onSignedIn()
            } else if session == nil {
                auth = .signedOut
                onSignedOut()
            }
        }
    }

    private func onSignedIn() async {
        guard let uid = backend.userId else { return }
        blocklist = BlockListStore(userId: uid).load()
        async let pro = backend.isPro()
        async let allowance = backend.freeDailyTasks()
        isPro = await pro
        freeDailyTasks = await allowance
        await refresh()
        await webFilter.refresh()
        startGatekeeper()
    }

    private func onSignedOut() {
        focus?.stop()
        focus = nil
        tasks = []
        blocklist = []
        aiBlocked = []
        balanceSeconds = 0
        gateTimer?.invalidate()
        shield.hide()
        Task { await webFilter.apply(hosts: [], enforce: false) }
    }

    func refresh() async {
        do {
            tasks = try await backend.fetchTodayTasks()
            await syncBalance()
        } catch {
            errorMessage = "Couldn't load your tasks. Check your connection."
        }
    }

    func signOut() async { await backend.signOut() }

    // MARK: Tasks

    func addTask(title: String, category: TaskCategory, minutes: Int) async -> Bool {
        if let problem = TaskTitleRules.problem(with: title) { errorMessage = problem; return false }
        do {
            let task = try await backend.addTask(title: title.trimmingCharacters(in: .whitespacesAndNewlines),
                                                 category: category, minutes: minutes, pro: isPro)
            tasks.insert(task, at: 0)
            return true
        } catch {
            errorMessage = "Couldn't save the task. Try again."
            return false
        }
    }

    func deleteTask(_ task: DriftTask) async {
        do {
            try await backend.deleteTask(task.id)
            tasks.removeAll { $0.id == task.id }
        } catch { errorMessage = "Couldn't delete the task." }
    }

    func startFocus(on task: DriftTask) {
        if case .unavailable(let why) = judgeAvailability { errorMessage = why; return }
        if let left = freeTasksLeft, left == 0 {
            errorMessage = BackendError.server(status: 402, code: "free_limit", limit: freeDailyTasks, requiredSeconds: nil).errorDescription
            return
        }
        focus?.stop()
        aiBlocked = []
        allowedForTask = []
        relevanceCache = [:]
        let session = FocusSession(task: task, backend: backend, sensor: sensor, judge: judge)
        session.onOffTask = { [weak self] sample in self?.flagOffTask(sample.blockTarget) }
        session.onCompleted = { [weak self] credits, xp in
            Task { await self?.completed(task: task, credits: credits, xp: xp) }
        }
        focus = session
        session.start()
    }

    func endFocus() {
        focus?.stop()
        clearTaskBlocks()
    }

    func dismissFocus() {
        if focus?.isActive == false { focus = nil }
    }

    private func completed(task: DriftTask, credits: Int, xp: Int) async {
        clearTaskBlocks()
        do {
            await flushDrain()
            let result = try await backend.recordCompletion(task: task, credits: credits, xp: xp)
            balanceSeconds = result.balanceSeconds
            totalXp = result.totalXp
            if let i = tasks.firstIndex(where: { $0.id == task.id }) {
                tasks[i].done = true
                tasks[i].credits = credits
                tasks[i].xp = xp
            }
        } catch {
            errorMessage = "Your task was verified, but the time didn't save. Reopen Drift to retry."
        }
    }

    private func clearTaskBlocks() {
        aiBlocked = []
        allowedForTask = []
        relevanceCache = [:]
        Task { await pushFilterRules() }
    }

    // MARK: Blocklist

    func addBlockItem(_ item: BlockItem) {
        guard canAddBlockItem, !blocklist.contains(item), !AppConfig.neverBlock.contains(item.key) else { return }
        blocklist.append(item)
        persistBlocklist()
    }

    func removeBlockItem(_ item: BlockItem) {
        blocklist.removeAll { $0 == item }
        persistBlocklist()
    }

    private func persistBlocklist() {
        if let uid = backend.userId { BlockListStore(userId: uid).save(blocklist) }
        Task { await pushFilterRules() }
    }

    // MARK: AI blocking

    /// The model judged a sample off task. Block its target for the rest of
    /// the task, unless the user already cleared it or it's never blocked.
    private func flagOffTask(_ target: BlockItem) {
        guard !AppConfig.neverBlock.contains(target.key),
              !allowedForTask.contains(target.id),
              !aiBlocked.contains(target), !blocklist.contains(target) else { return }
        aiBlocked.append(target)
        Task { await pushFilterRules() }
        evaluateFront()
    }

    /// On an app switch during a task, ask the model up front whether the new
    /// app or site belongs to the task, so blocking doesn't wait for a sample.
    private func checkRelevance(of target: BlockItem) {
        guard let session = focus, session.isActive,
              !AppConfig.neverBlock.contains(target.key),
              !allowedForTask.contains(target.id),
              !blocklist.contains(target), !aiBlocked.contains(target) else { return }
        if let known = relevanceCache[target.id] {
            if !known { flagOffTask(target) }
            return
        }
        let title = session.task.title
        Task {
            guard let related = try? await judge.isRelated(task: title, target: target) else { return }
            relevanceCache[target.id] = related
            if !related { flagOffTask(target) }
        }
    }

    // MARK: Gatekeeper

    private func startGatekeeper() {
        gateTimer?.invalidate()
        gateTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.gateTick() }
        }
        let center = NSWorkspace.shared.notificationCenter
        observers.forEach(center.removeObserver)
        observers = [center.addObserver(forName: NSWorkspace.didActivateApplicationNotification,
                                        object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in await self?.frontAppChanged() }
        }]
        Task { await pushFilterRules() }
    }

    private func frontAppChanged() async {
        currentHost = nil
        evaluateFront()
        guard let sample = await sensor.quickSample() else { return }
        currentHost = sample.host
        lastHostRead = .now
        checkRelevance(of: BlockItem(kind: .app, key: sample.bundleID, name: sample.appName))
        if sample.host != nil { checkRelevance(of: sample.blockTarget) }
        evaluateFront()
    }

    private func gateTick() {
        // Browsers: re-read the tab's host every few seconds (tabs change
        // without an app switch).
        if let front = sensor.frontmostApp?.bundleIdentifier, AppConfig.browsers[front] != nil,
           Date.now.timeIntervalSince(lastHostRead) > 2 {
            lastHostRead = .now
            Task {
                let host = await sensor.quickSample()?.host
                if host != currentHost {
                    currentHost = host
                    if let host { checkRelevance(of: BlockItem(kind: .site, key: host, name: host)) }
                    evaluateFront()
                }
            }
        }

        if blockedFrontTarget() != nil, balanceSeconds > 0 {
            // Spending earned time.
            balanceSeconds -= 1
            pendingDrainSeconds += 1
            if balanceSeconds == 0 { Task { await pushFilterRules() } }
        }
        evaluateFront()

        if Date.now.timeIntervalSince(lastServerSync) > 30 {
            lastServerSync = .now
            Task {
                await syncBalance()
                // Reconcile: a no-op unless the filter's rules have drifted.
                await webFilter.refresh()
                await pushFilterRules()
            }
        }
    }

    /// What in front is blocked, if anything: the site first, then the app.
    private func blockedFrontTarget() -> BlockItem? {
        guard let app = sensor.frontmostApp, let bundleID = app.bundleIdentifier,
              !AppConfig.neverBlock.contains(bundleID) else { return nil }
        let blocked = blocklist + aiBlocked
        if let host = currentHost,
           let hit = blocked.first(where: { $0.kind == .site && FilterShared.host(host, matches: $0.key) }) {
            return hit
        }
        return blocked.first { $0.kind == .app && $0.key == bundleID }
    }

    private func evaluateFront() {
        guard let target = blockedFrontTarget(), balanceSeconds <= 0 else {
            shield.hide()
            return
        }
        let isAI = aiBlocked.contains(target)
        // Sites in a browser we can drive: show Drift's block page in the tab
        // itself. The overlay below is the fallback (App Store build, no
        // permission, or a browser that refused).
        if target.kind == .site, !AppConfig.isAppStore,
           let browser = sensor.frontmostApp?.bundleIdentifier, AppConfig.browsers[browser] != nil {
            if redirectingHost == target.key { return }
            if let page = BrowserAccess.blockPageURL(site: target.key, offTaskFor: isAI ? focus?.task.title : nil) {
                redirectingHost = target.key
                Task {
                    let ok = await BrowserAccess.redirectFrontTab(of: browser, to: page)
                    redirectingHost = nil
                    if ok {
                        currentHost = nil
                        shield.hide()
                    } else {
                        showShield(for: target, isAI: isAI)
                    }
                }
                return
            }
        }
        showShield(for: target, isAI: isAI)
    }

    private func showShield(for target: BlockItem, isAI: Bool) {
        let reason: ShieldReason = isAI ? .offTask(task: focus?.task.title ?? "") : .listed
        shield.show(target: target, reason: reason, actions: ShieldActions(
            backToWork: { [weak self] in self?.leaveBlocked(target) },
            allowForTask: isAI ? { [weak self] in self?.allowForTask(target) } : nil))
        // Sites are stopped by the filter; for apps, hide them as well.
        if target.kind == .app { sensor.frontmostApp?.hide() }
    }

    private func leaveBlocked(_ target: BlockItem) {
        shield.hide()
        if target.kind == .app {
            NSRunningApplication.runningApplications(withBundleIdentifier: target.key).forEach { $0.hide() }
        }
        NSApp.activate()
    }

    /// driftmac:// links from the in-browser block page.
    func handle(url: URL) {
        NSApp.activate()
        guard url.host == "allow",
              let raw = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "site" })?.value,
              let host = FilterShared.normalizedHost(raw),
              let target = aiBlocked.first(where: { $0.kind == .site && $0.key == host })
        else { return }
        // Only model-flagged sites can be cleared this way; the user's own
        // list is never unblocked by a link.
        allowForTask(target)
    }

    private func allowForTask(_ target: BlockItem) {
        allowedForTask.insert(target.id)
        aiBlocked.removeAll { $0 == target }
        relevanceCache[target.id] = true
        shield.hide()
        Task { await pushFilterRules() }
    }

    private func pushFilterRules() async {
        let hosts = (blocklist + aiBlocked).filter { $0.kind == .site }.map(\.key)
        await webFilter.apply(hosts: hosts, enforce: balanceSeconds <= 0)
    }

    // MARK: Balance

    /// Server balance is shared with the phone. Local drain since the last
    /// sync is subtracted from whatever the server now says, then written.
    private func syncBalance() async {
        guard let stats = try? await backend.fetchStats() else { return }
        totalXp = stats.totalXp
        let drained = pendingDrainSeconds
        pendingDrainSeconds = 0
        let next = max(0, stats.balanceSeconds - drained)
        let wasZero = balanceSeconds <= 0
        balanceSeconds = next
        if drained > 0 {
            do { try await backend.writeStats(balanceSeconds: next) } catch { pendingDrainSeconds += drained }
        }
        if wasZero != (next <= 0) { await pushFilterRules() }
    }

    private func flushDrain() async { await syncBalance() }
}

extension Notification.Name {
    static let driftShowSetupGuide = Notification.Name("driftShowSetupGuide")
}
