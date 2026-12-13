import Foundation

/// A row of public.tasks, the same table the iPhone app uses.
struct DriftTask: Codable, Identifiable, Hashable, Sendable {
    var id: UUID
    var userId: UUID
    var title: String
    var category: String
    var minutes: Int
    var credits: Int
    var xp: Int
    var done: Bool
    var aiCheck: Bool
    var taskDate: String
    var completedAt: Date?
    var createdAt: Date?
    var verifiedAt: Date?

    enum CodingKeys: String, CodingKey {
        case id, title, category, minutes, credits, xp, done
        case userId = "user_id"
        case aiCheck = "ai_check"
        case taskDate = "task_date"
        case completedAt = "completed_at"
        case createdAt = "created_at"
        case verifiedAt = "verified_at"
    }
}

/// Insert shape for public.tasks.
struct NewTaskRow: Encodable, Sendable {
    let user_id: UUID
    let title: String
    let category: String
    let minutes: Int
    let credits: Int
    let xp: Int
    let done = false
    let ai_check = true
    let ai_valued = false
    let task_date: String
}

/// Something that can be blocked: an app (by bundle ID) or a website (by host).
struct BlockItem: Codable, Identifiable, Hashable, Sendable {
    enum Kind: String, Codable, Sendable { case app, site }
    var kind: Kind
    /// Bundle identifier for apps, normalised host for sites.
    var key: String
    var name: String
    var id: String { "\(kind.rawValue):\(key)" }
}

/// The same set as the iPhone app (Drift.jsx CATS, evaluate-task).
enum TaskCategory: String, CaseIterable, Identifiable, Sendable {
    case work, learning, life, social, physical, outdoor
    /// What a Mac can actually watch you do: screen work.
    static let onMac: [TaskCategory] = [.work, .learning, .life, .social]
    var id: String { rawValue }
    var label: String { rawValue.capitalized }
}

enum DayKey {
    /// The local date as YYYY-MM-DD, matching the app's todayKey().
    static func today(_ date: Date = .now) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }
}
