import AppKit
import Carbon

/// Talks to browsers over Apple Events (Direct build only; the App Store
/// sandbox forbids it). Used to read the front tab's address and to send a
/// blocked tab to Drift's block page, so the block shows inside the browser
/// instead of as a failed connection.
///
/// macOS asks once per browser: "Drift wants access to control Google Chrome."
enum BrowserAccess {
    enum Permission: Equatable { case granted, denied, notAsked, browserNotRunning, unavailable }

    /// The block page bundled in the app, as a file URL with its parameters.
    static func blockPageURL(site: String, offTaskFor task: String?) -> URL? {
        guard let page = Bundle.main.url(forResource: "blocked", withExtension: "html"),
              var c = URLComponents(url: page, resolvingAgainstBaseURL: false) else { return nil }
        var items = [URLQueryItem(name: "site", value: site)]
        if let task, !task.isEmpty {
            items.append(URLQueryItem(name: "reason", value: "offtask"))
            items.append(URLQueryItem(name: "task", value: task))
        }
        c.queryItems = items
        return c.url
    }

    /// The default browser's bundle ID, if Drift knows how to drive it.
    static var defaultBrowser: String? {
        guard let url = NSWorkspace.shared.urlForApplication(toOpen: URL(string: "https://example.com")!),
              let id = Bundle(url: url)?.bundleIdentifier, AppConfig.browsers[id] != nil else { return nil }
        return id
    }

    /// Known browsers that are installed, default first.
    static var installedBrowsers: [String] {
        let installed = AppConfig.browsers.keys.filter {
            NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0) != nil
        }.sorted()
        guard let d = defaultBrowser else { return installed }
        return [d] + installed.filter { $0 != d }
    }

    /// Current permission, without prompting. Blocks briefly; call off the main thread.
    static func permission(for bundleID: String, ask: Bool = false) -> Permission {
        #if APPSTORE
        return .unavailable
        #else
        var target = AEAddressDesc()
        let status: OSStatus = bundleID.withCString { ptr in
            AECreateDesc(DescType(typeApplicationBundleID), ptr, strlen(ptr), &target)
            defer { AEDisposeDesc(&target) }
            return AEDeterminePermissionToAutomateTarget(&target, AEEventClass(typeWildCard),
                                                         AEEventID(typeWildCard), ask)
        }
        switch Int(status) {
        case Int(noErr): return .granted
        case Int(errAEEventNotPermitted): return .denied
        case Int(errAEEventWouldRequireUserConsent): return .notAsked
        case Int(procNotFound): return .browserNotRunning
        default: return .denied
        }
        #endif
    }

    /// Opens the browser if needed and asks macOS for permission (shows the prompt).
    static func requestPermission(for bundleID: String) async -> Permission {
        if NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).isEmpty,
           let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleID) {
            let config = NSWorkspace.OpenConfiguration()
            config.activates = false
            _ = try? await NSWorkspace.shared.openApplication(at: url, configuration: config)
            try? await Task.sleep(for: .seconds(1.5))
        }
        return await Task.detached { permission(for: bundleID, ask: true) }.value
    }

    /// Points the front tab of `bundleID` at `url`. Returns false if it couldn't.
    static func redirectFrontTab(of bundleID: String, to url: URL) async -> Bool {
        #if APPSTORE
        return false
        #else
        guard let app = AppConfig.browsers[bundleID] else { return false }
        let target = url.absoluteString.replacingOccurrences(of: "\"", with: "%22")
        let script = bundleID == "com.apple.Safari"
            ? "tell application \"\(app)\" to set URL of front document to \"\(target)\""
            : "tell application \"\(app)\" to set URL of active tab of front window to \"\(target)\""
        return await Task.detached(priority: .userInitiated) {
            var error: NSDictionary?
            _ = NSAppleScript(source: script)?.executeAndReturnError(&error)
            return error == nil
        }.value
        #endif
    }
}
