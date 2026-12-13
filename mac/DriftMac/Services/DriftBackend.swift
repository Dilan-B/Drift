import Foundation
import Supabase

/// Everything the Mac app says to Supabase. Same project, tables and rules as
/// the iPhone app (see sync.js), so one account, one task list, one balance.
///
/// Gating is enforced server-side (mac-focus, is_pro); nothing here is trusted
/// by the server beyond what RLS already lets a user write to their own rows.
@MainActor
final class DriftBackend {
    static let shared = DriftBackend()

    /// Drift's own keychain service. The library default ("supabase.gotrue.swift")
    /// is shared by every supabase-swift app on the Mac, so a session left by
    /// another tool signed this app straight in.
    let client = SupabaseClient(
        supabaseURL: AppConfig.supabaseURL,
        supabaseKey: AppConfig.supabaseAnonKey,
        options: SupabaseClientOptions(auth: .init(
            storage: KeychainLocalStorage(service: "com.sanghani.drift.mac.auth"),
            emitLocalSessionAsInitialSession: true))
    )

    var userId: UUID? { client.auth.currentUser?.id }

    // MARK: Auth (email + password with an 8-digit code, or Sign in with Apple)

    func signIn(email: String, password: String) async throws {
        try await client.auth.signIn(email: email, password: password)
    }

    /// Creates the account; Supabase emails the 8-digit code verifySignUp takes.
    func signUp(email: String, password: String) async throws {
        try await client.auth.signUp(email: email, password: password)
    }

    func verifySignUp(email: String, code: String) async throws {
        try await client.auth.verifyOTP(email: email, token: code, type: .signup)
    }

    func signInWithApple(idToken: String, nonce: String) async throws {
        try await client.auth.signInWithIdToken(
            credentials: OpenIDConnectCredentials(provider: .apple, idToken: idToken, nonce: nonce))
    }

    func signOut() async {
        try? await client.auth.signOut()
    }

    // MARK: Tasks

    func fetchTodayTasks() async throws -> [DriftTask] {
        guard let uid = userId else { return [] }
        return try await client.from("tasks")
            .select("id, user_id, title, category, minutes, credits, xp, done, ai_check, task_date, completed_at, created_at, verified_at")
            .eq("user_id", value: uid)
            .filter("deleted_at", operator: "is", value: "null")
            .eq("task_date", value: DayKey.today())
            .order("created_at", ascending: false)
            .limit(100)
            .execute().value
    }

    /// Pro: the AI values the task (evaluate-task, same as iPhone). Its credits
    /// are capped again by mac-focus at payout, so this only sets the price.
    struct Valuation: Decodable, Sendable {
        let credits: Int
        let xp: Int
        let category: String?
    }
    private struct ValuationBody: Encodable, Sendable { let title: String; let mins: Int; let locale: String }

    func valueTask(title: String, minutes: Int) async -> Valuation? {
        let locale = Locale.current.language.languageCode?.identifier ?? "en"
        let v: Valuation? = try? await invoke("evaluate-task",
                                             body: ValuationBody(title: title, mins: minutes, locale: locale))
        guard let v, v.credits > 0 else { return nil }
        let credits = Rewards.capReward(v.credits, minutes: minutes)
        return Valuation(credits: credits, xp: max(5, Int((Double(credits) * 0.6 + 8).rounded())),
                         category: v.category)
    }

    func addTask(title: String, category: TaskCategory, minutes: Int, pro: Bool = false) async throws -> DriftTask {
        guard let uid = userId else { throw BackendError.signedOut }
        let flat = Rewards.freeTierCredits(minutes: minutes)
        let valued = pro ? await valueTask(title: title, minutes: minutes) : nil
        let cat = valued?.category.flatMap(TaskCategory.init(rawValue:)) ?? category
        let row = NewTaskRow(user_id: uid, title: title, category: cat.rawValue,
                             minutes: minutes, credits: valued?.credits ?? flat.credits, xp: valued?.xp ?? flat.xp,
                             task_date: DayKey.today())
        return try await client.from("tasks")
            .insert(row, returning: .representation)
            .select("id, user_id, title, category, minutes, credits, xp, done, ai_check, task_date, completed_at, created_at, verified_at")
            .single()
            .execute().value
    }

    /// Soft delete only (DATA_MODEL.md).
    func deleteTask(_ id: UUID) async throws {
        guard let uid = userId else { return }
        try await client.from("tasks")
            .update(["deleted_at": ISO8601DateFormatter().string(from: .now)])
            .eq("id", value: id).eq("user_id", value: uid)
            .execute()
    }

    // MARK: Focus sessions (mac-focus edge function)

    struct StartResponse: Decodable, Sendable {
        let sessionId: UUID
        let startedAt: String
        let requiredSeconds: Int
    }

    struct ClaimResponse: Decodable, Sendable {
        let verified: Bool
        let credits: Int
        let xp: Int
        let onTaskSeconds: Int
    }

    func startFocus(taskId: UUID) async throws -> StartResponse {
        try await invoke("mac-focus", body: StartBody(action: "start", taskId: taskId))
    }

    func claimFocus(sessionId: UUID, onTaskSeconds: Int, summary: String) async throws -> ClaimResponse {
        let tz = -TimeZone.current.secondsFromGMT() / 60 // Date#getTimezoneOffset() sign
        return try await invoke("mac-focus", body: ClaimBody(
            action: "claim", sessionId: sessionId, onTaskSeconds: onTaskSeconds,
            summary: String(summary.prefix(600)), tzOffsetMin: tz))
    }

    private struct StartBody: Encodable { let action: String; let taskId: UUID }
    private struct ClaimBody: Encodable {
        let action: String; let sessionId: UUID; let onTaskSeconds: Int
        let summary: String; let tzOffsetMin: Int
    }
    private struct ErrorBody: Decodable { let error: String?; let limit: Int?; let requiredSeconds: Int? }

    private func invoke<T: Decodable & Sendable, B: Encodable & Sendable>(_ fn: String, body: B) async throws -> T {
        do {
            return try await client.functions.invoke(fn, options: FunctionInvokeOptions(body: body))
        } catch let FunctionsError.httpError(code, data) {
            let parsed = try? JSONDecoder().decode(ErrorBody.self, from: data)
            throw BackendError.server(status: code, code: parsed?.error ?? "unknown",
                                      limit: parsed?.limit, requiredSeconds: parsed?.requiredSeconds)
        }
    }

    // MARK: Completion, ledger, balance (same writes as Drift.jsx on completion)

    /// Marks the task done and pays the credits. Called only after mac-focus
    /// has stamped verified_at, with the credits it returned.
    func recordCompletion(task: DriftTask, credits: Int, xp: Int) async throws -> (balanceSeconds: Int, totalXp: Int) {
        guard let uid = userId else { throw BackendError.signedOut }
        let now = ISO8601DateFormatter().string(from: .now)
        try await client.from("tasks")
            .update(TaskDonePatch(done: true, completed_at: now, credits: credits, xp: xp))
            .eq("id", value: task.id).eq("user_id", value: uid)
            .execute()

        let stats = try await fetchStats()
        let newBalance = stats.balanceSeconds + credits * 60
        let newXp = stats.totalXp + xp
        try await client.from("credit_ledger").insert(LedgerRow(
            user_id: uid, delta: credits, reason: "task_complete",
            ref_id: task.id.uuidString, balance_after: Int((Double(newBalance) / 60).rounded(.up))
        )).execute()
        try await writeStats(balanceSeconds: newBalance, totalXp: newXp)
        return (newBalance, newXp)
    }

    struct Stats: Decodable, Sendable {
        let totalXp: Int
        let balanceSeconds: Int
        enum CodingKeys: String, CodingKey { case totalXp = "total_xp"; case balanceSeconds = "balance_seconds" }
    }

    func fetchStats() async throws -> Stats {
        guard let uid = userId else { throw BackendError.signedOut }
        return try await client.from("profiles")
            .select("total_xp, balance_seconds")
            .eq("id", value: uid).single()
            .execute().value
    }

    /// balance_seconds: newest write wins (sync.js). total_xp only rises.
    func writeStats(balanceSeconds: Int? = nil, totalXp: Int? = nil) async throws {
        guard let uid = userId else { return }
        var patch: [String: Int] = [:]
        if let b = balanceSeconds { patch["balance_seconds"] = max(0, b) }
        if let x = totalXp { patch["total_xp"] = max(0, x) }
        guard !patch.isEmpty else { return }
        try await client.from("profiles").update(patch).eq("id", value: uid).execute()
    }

    // MARK: Entitlement

    /// public.is_pro() is the one definition of Pro (CLAUDE.md). UX only here.
    func isPro() async -> Bool {
        guard let uid = userId else { return false }
        return (try? await client.rpc("is_pro", params: ["p_uid": uid.uuidString]).execute().value) ?? false
    }

    func freeDailyTasks() async -> Int {
        struct Row: Decodable { let value: String? }
        let row: Row? = try? await client.from("app_config")
            .select("value").eq("key", value: "free_daily_tasks").single().execute().value
        return row?.value.flatMap(Int.init) ?? FreeTier.fallbackDailyTasks
    }

    private struct TaskDonePatch: Encodable { let done: Bool; let completed_at: String; let credits: Int; let xp: Int }
    private struct LedgerRow: Encodable {
        let user_id: UUID; let delta: Int; let reason: String; let ref_id: String; let balance_after: Int
    }
}

enum BackendError: LocalizedError {
    case signedOut
    case server(status: Int, code: String, limit: Int?, requiredSeconds: Int?)

    var errorDescription: String? {
        switch self {
        case .signedOut: return "You're signed out."
        case let .server(_, code, limit, required):
            switch code {
            case "free_limit":
                return "The free plan includes \(limit ?? FreeTier.fallbackDailyTasks) verified tasks a day. Go Pro on your iPhone for unlimited tasks, or come back tomorrow."
            case "not_enough_focus":
                let mins = (required ?? 0) / 60
                return "Drift needs about \(mins) focused minutes on this task before it counts."
            case "child_account":
                return "Family accounts aren't supported on Mac yet."
            case "already_verified": return "This task is already done."
            case "rate_limit": return "Too many sessions this hour. Try again soon."
            case "session_expired": return "That session ran too long. Start the task again."
            default: return "Something went wrong (\(code)). Try again."
            }
        }
    }
}
