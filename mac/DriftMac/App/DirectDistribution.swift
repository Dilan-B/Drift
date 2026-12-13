import AppKit
import os

private let log = Logger(subsystem: "com.sanghani.drift.mac", category: "Distribution")

/// Things only the website download needs; the App Store handles both itself.
@MainActor
enum DirectDistribution {
    /// Where the download build checks for a newer version. A small JSON file
    /// on the website: {"version": "0.2.0", "url": "https://…/Drift.dmg", "notes": "…"}
    static let latestURL = URL(string: "https://driftproductivity.com/mac/latest.json")!

    static func launchChecks() {
        #if !APPSTORE
        moveToApplicationsIfNeeded()
        Task { await checkForUpdate(userInitiated: false) }
        #endif
    }

    // MARK: Move to Applications

    /// macOS only installs a system extension (Drift's website filter) from an
    /// app in /Applications, so offer to move it there on first launch.
    private static func moveToApplicationsIfNeeded() {
        let bundle = Bundle.main.bundleURL.resolvingSymlinksInPath()
        guard !bundle.path.hasPrefix("/Applications/") else { return }
        #if DEBUG
        // Xcode runs from DerivedData; don't nag during development.
        if bundle.path.contains("/DerivedData/") || bundle.path.contains("/build/") { return }
        #endif

        let alert = NSAlert()
        alert.messageText = "Move Drift to Applications?"
        alert.informativeText = "Drift's website blocking only works when Drift is in your Applications folder."
        alert.addButton(withTitle: "Move to Applications")
        alert.addButton(withTitle: "Not now")
        NSApp.activate()
        guard alert.runModal() == .alertFirstButtonReturn else { return }

        let target = URL(fileURLWithPath: "/Applications").appendingPathComponent(bundle.lastPathComponent)
        let fm = FileManager.default
        do {
            if fm.fileExists(atPath: target.path) {
                // Replace an older copy, keeping it recoverable in the Trash.
                NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "")
                    .filter { $0.bundleURL?.resolvingSymlinksInPath() == target }
                    .forEach { $0.terminate() }
                try fm.trashItem(at: target, resultingItemURL: nil)
            }
            try fm.copyItem(at: bundle, to: target)
        } catch {
            log.error("Move to Applications failed: \(error.localizedDescription, privacy: .public)")
            let fail = NSAlert()
            fail.messageText = "Couldn't move Drift"
            fail.informativeText = "Drag Drift into your Applications folder yourself, then open it from there."
            fail.runModal()
            return
        }
        // Remove the original if we can (not possible from a disk image), then
        // reopen from Applications.
        if !bundle.path.hasPrefix("/Volumes/") { try? fm.trashItem(at: bundle, resultingItemURL: nil) }
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        NSWorkspace.shared.openApplication(at: target, configuration: config) { _, _ in
            Task { @MainActor in NSApp.terminate(nil) }
        }
    }

    // MARK: Updates

    struct Latest: Decodable {
        let version: String
        let url: URL
        let notes: String?
    }

    static var currentVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
    }

    /// True when `a` is a newer dotted version than `b` ("0.10.0" > "0.9.1").
    nonisolated static func isNewer(_ a: String, than b: String) -> Bool {
        let x = a.split(separator: ".").map { Int($0) ?? 0 }
        let y = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(x.count, y.count) {
            let l = i < x.count ? x[i] : 0, r = i < y.count ? y[i] : 0
            if l != r { return l > r }
        }
        return false
    }

    private static let skippedKey = "drift.mac.update.skipped"

    static func checkForUpdate(userInitiated: Bool) async {
        var request = URLRequest(url: latestURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue("Drift-Mac/\(currentVersion)", forHTTPHeaderField: "User-Agent")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let latest = try? JSONDecoder().decode(Latest.self, from: data),
              latest.url.scheme == "https"
        else {
            if userInitiated { inform("Couldn't check for updates", "Try again later.") }
            return
        }
        guard isNewer(latest.version, than: currentVersion) else {
            if userInitiated { inform("Drift is up to date", "You have version \(currentVersion).") }
            return
        }
        if !userInitiated, UserDefaults.standard.string(forKey: skippedKey) == latest.version { return }

        let alert = NSAlert()
        alert.messageText = "Drift \(latest.version) is available"
        alert.informativeText = (latest.notes.map { $0 + "\n\n" } ?? "")
            + "You have \(currentVersion). Download the new version, then drag it into Applications to replace this one."
        alert.addButton(withTitle: "Download")
        alert.addButton(withTitle: "Later")
        alert.addButton(withTitle: "Skip this version")
        NSApp.activate()
        switch alert.runModal() {
        case .alertFirstButtonReturn: NSWorkspace.shared.open(latest.url)
        case .alertThirdButtonReturn: UserDefaults.standard.set(latest.version, forKey: skippedKey)
        default: break
        }
    }

    private static func inform(_ title: String, _ body: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = body
        NSApp.activate()
        alert.runModal()
    }
}
