import Foundation

/// Drift's earning rules, ported from Drift.jsx (capReward / freeTierCredits)
/// and freeTier.js. The server (mac-focus) recomputes the payout with the same
/// numbers, so this is the preview the user sees before they start.
enum Rewards {
    static let freeTierMultiplier = 0.6
    static let maxRewardRatio = 0.5
    static let minRewardRatio = 0.25
    static let maxRewardMinutes = 60

    /// Share of a task's length the on-device judge must see on-task before
    /// the task counts as done. Mirrors REQUIRED_FRACTION in mac-focus.
    static let requiredFraction = 0.8
    static let requiredMinSeconds = 60
    static let requiredMaxSeconds = 150 * 60

    static func capReward(_ credits: Int, minutes: Int) -> Int {
        let m = Double(minutes)
        let floor = max(1, Int((m * minRewardRatio).rounded(.up)))
        let cap = max(1, Int((m * maxRewardRatio).rounded(.down)))
        return min(maxRewardMinutes, max(floor, min(credits, cap)))
    }

    static func freeTierCredits(minutes: Int) -> (credits: Int, xp: Int) {
        let raw = max(1, Int((Double(minutes) * freeTierMultiplier).rounded()))
        let credits = capReward(raw, minutes: minutes)
        return (credits, xp(forCredits: credits))
    }

    static func xp(forCredits credits: Int) -> Int {
        max(5, Int((Double(credits) * 0.6 + 8).rounded()))
    }

    static func requiredOnTaskSeconds(minutes: Int) -> Int {
        min(requiredMaxSeconds, max(requiredMinSeconds, Int((Double(minutes * 60) * requiredFraction).rounded())))
    }
}

/// freeTier.js, Mac side. Client checks are UX only; mac-focus enforces the
/// daily allowance.
enum FreeTier {
    /// Apps + websites. Mirrors FREE_BLOCK_LIMIT.
    static let blockLimit = 3
    static let fallbackDailyTasks = 3
}

/// Task-title checks from Drift.jsx, so a Mac task can't be "stuff".
enum TaskTitleRules {
    static let minLength = 4
    static let minWords = 2
    private static let vague = try! NSRegularExpression(
        pattern: #"^(stuff|things?|work|task|do it|idk|whatever|something|nothing|asdf|aaa+|test|hi|hey|lol|ok|yes|no|\.+|!+|\?+)$"#,
        options: .caseInsensitive)

    static func problem(with title: String) -> String? {
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let range = NSRange(t.startIndex..., in: t)
        if vague.firstMatch(in: t, range: range) != nil { return "Say what you'll actually do." }
        if t.count < minLength || t.split(separator: " ").count < minWords {
            return "Describe the task in a few words, like “Write history essay intro”."
        }
        return nil
    }
}
