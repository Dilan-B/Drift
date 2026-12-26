import Foundation

/// Values from Info.plist, filled from Config/Shared.xcconfig at build time.
enum AppConfig {
    static var supabaseURL: URL {
        guard let s = Bundle.main.object(forInfoDictionaryKey: "DriftSupabaseURL") as? String,
              let url = URL(string: s) else { fatalError("DriftSupabaseURL missing from Info.plist") }
        return url
    }
    static var supabaseAnonKey: String {
        guard let s = Bundle.main.object(forInfoDictionaryKey: "DriftSupabaseAnonKey") as? String, !s.isEmpty
        else { fatalError("DriftSupabaseAnonKey missing from Info.plist") }
        return s
    }
    static var filterBundleID: String {
        (Bundle.main.object(forInfoDictionaryKey: "DriftFilterBundleID") as? String)
            ?? "com.sanghani.drift.mac.filter"
    }

    /// True in the Mac App Store build (sandboxed).
    static var isAppStore: Bool {
        #if APPSTORE
        true
        #else
        false
        #endif
    }

    /// Apps that are never blocked, whatever the list or the model says:
    /// blocking these would lock the user out of their own Mac or of Drift.
    static let neverBlock: Set<String> = [
        Bundle.main.bundleIdentifier ?? "com.sanghani.drift.mac",
        "com.apple.finder", "com.apple.systempreferences", "com.apple.SystemSettings",
        "com.apple.loginwindow", "com.apple.dock", "com.apple.ActivityMonitor",
        "com.apple.SecurityAgent", "com.apple.controlcenter",
        "com.apple.notificationcenterui", "com.apple.Spotlight",
    ]

    /// Browsers Drift knows how to read a tab address from (Direct build).
    static let browsers: [String: String] = [
        "com.apple.Safari": "Safari",
        "com.google.Chrome": "Google Chrome",
        "company.thebrowser.Browser": "Arc",
        "com.microsoft.edgemac": "Microsoft Edge",
        "com.brave.Browser": "Brave Browser",
    ]
}
