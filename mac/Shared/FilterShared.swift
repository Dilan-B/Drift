import Foundation

/// The contract between the app and the DriftMacFilter system extension.
///
/// The extension runs as root in its own container, so it cannot read the
/// app's UserDefaults. The app hands it rules through the filter's
/// `vendorConfiguration`, which the system delivers to the provider whenever
/// the app saves a new configuration.
public enum FilterShared {
    /// [String]: hosts to block, lowercased, without scheme or "www.".
    public static let blockedHostsKey = "blockedHosts"
    /// Bool: false while the user is spending earned time (nothing is blocked).
    public static let enforceKey = "enforce"

    /// Normalises "https://www.YouTube.com/watch" → "youtube.com".
    public static func normalizedHost(_ raw: String) -> String? {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !s.isEmpty else { return nil }
        if !s.contains("://") { s = "https://" + s }
        guard var host = URL(string: s)?.host, host.contains(".") else { return nil }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        return host
    }

    /// True if `host` is `rule` or a subdomain of it (m.youtube.com ⊂ youtube.com).
    public static func host(_ host: String, matches rule: String) -> Bool {
        let h = host.lowercased()
        return h == rule || h.hasSuffix("." + rule)
    }

    public static func isBlocked(host: String, rules: [String]) -> Bool {
        rules.contains { Self.host(host, matches: $0) }
    }
}
