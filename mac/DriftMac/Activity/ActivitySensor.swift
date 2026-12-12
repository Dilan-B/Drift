import AppKit
import ScreenCaptureKit
import Vision

/// One look at what the user is doing right now. Built and judged on this Mac;
/// none of it is uploaded or written to disk.
struct ActivitySample: Sendable {
    let at: Date
    let bundleID: String
    let appName: String
    let windowTitle: String?
    /// Host of the front browser tab, when it could be read.
    let host: String?
    /// A trimmed sample of the text visible in the front window (OCR).
    let screenText: String?

    /// What the on-device model is shown. Bounded so a sample fits easily in
    /// the model's context alongside the instructions.
    var promptDescription: String {
        var lines = ["App: \(appName) (\(bundleID))"]
        if let windowTitle, !windowTitle.isEmpty { lines.append("Window title: \(windowTitle.prefix(200))") }
        if let host { lines.append("Website: \(host)") }
        if let screenText, !screenText.isEmpty { lines.append("Visible text (excerpt):\n\(screenText.prefix(1200))") }
        return lines.joined(separator: "\n")
    }

    /// Identifies what would be blocked: the site if there is one, else the app.
    var blockTarget: BlockItem {
        if let host { return BlockItem(kind: .site, key: host, name: host) }
        return BlockItem(kind: .app, key: bundleID, name: appName)
    }
}

/// Reads the front app, its window title, the browser tab's host and the
/// window's text. Needs Screen Recording permission for titles and text;
/// without it, samples carry the app only.
@MainActor
final class ActivitySensor {
    var frontmostApp: NSRunningApplication? { NSWorkspace.shared.frontmostApplication }

    static var hasScreenAccess: Bool { CGPreflightScreenCaptureAccess() }
    static func requestScreenAccess() { _ = CGRequestScreenCaptureAccess() }

    /// Quick sample: app, title and host, no OCR. Used on every app switch.
    func quickSample() async -> ActivitySample? {
        guard let app = frontmostApp, let bundleID = app.bundleIdentifier else { return nil }
        let window = Self.hasScreenAccess ? await frontWindow(pid: app.processIdentifier) : nil
        return ActivitySample(
            at: .now, bundleID: bundleID, appName: app.localizedName ?? bundleID,
            windowTitle: window?.title, host: await browserHost(bundleID: bundleID, windowTitle: window?.title),
            screenText: nil)
    }

    /// Full sample with on-screen text. Used for the periodic focus check.
    func fullSample() async -> ActivitySample? {
        guard let app = frontmostApp, let bundleID = app.bundleIdentifier else { return nil }
        var title: String?
        var text: String?
        if Self.hasScreenAccess, let window = await frontWindow(pid: app.processIdentifier) {
            title = window.title
            text = await recognizeText(in: window)
        }
        var host = await browserHost(bundleID: bundleID, windowTitle: title)
        if host == nil, AppConfig.browsers[bundleID] != nil, let text {
            host = Self.hostFromText(text)
        }
        return ActivitySample(at: .now, bundleID: bundleID, appName: app.localizedName ?? bundleID,
                              windowTitle: title, host: host, screenText: text)
    }

    // MARK: Window and text

    private func frontWindow(pid: pid_t) async -> SCWindow? {
        guard let content = try? await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        else { return nil }
        return content.windows.first {
            $0.owningApplication?.processID == pid && $0.windowLayer == 0 && $0.frame.width > 200
        }
    }

    private func recognizeText(in window: SCWindow) async -> String? {
        let filter = SCContentFilter(desktopIndependentWindow: window)
        let config = SCStreamConfiguration()
        // Point size, not pixels: half resolution on Retina, plenty for OCR.
        config.width = max(1, Int(window.frame.width))
        config.height = max(1, Int(window.frame.height))
        config.showsCursor = false
        guard let image = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        else { return nil }
        return await Task.detached(priority: .utility) {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .fast
            request.usesLanguageCorrection = false
            try? VNImageRequestHandler(cgImage: image).perform([request])
            let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
            return lines.isEmpty ? nil : String(lines.joined(separator: "\n").prefix(2000))
        }.value
    }

    // MARK: Browser host

    /// The front tab's host. The Direct build asks the browser over Apple
    /// Events; the App Store build can't (sandbox), and falls back to reading
    /// an address out of the window's text.
    private func browserHost(bundleID: String, windowTitle: String?) async -> String? {
        #if APPSTORE
        return nil
        #else
        guard let appName = AppConfig.browsers[bundleID] else { return nil }
        let script = bundleID == "com.apple.Safari"
            ? "tell application \"\(appName)\" to get URL of front document"
            : "tell application \"\(appName)\" to get URL of active tab of front window"
        let url: String? = await Task.detached(priority: .utility) {
            var error: NSDictionary?
            return NSAppleScript(source: script)?.executeAndReturnError(&error).stringValue
        }.value
        return url.flatMap(FilterShared.normalizedHost)
        #endif
    }

    private static let hostPattern = try! NSRegularExpression(
        pattern: #"\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|co|tv|app|edu|gov|me|gg|ai|dev|uk|ca|de|fr|jp))\b"#,
        options: .caseInsensitive)

    /// First thing that looks like a domain in the top few OCR lines, which is
    /// where a browser's address bar is.
    static func hostFromText(_ text: String) -> String? {
        for line in text.split(separator: "\n").prefix(6) {
            let s = String(line)
            if let m = hostPattern.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)),
               let r = Range(m.range(at: 1), in: s) {
                return FilterShared.normalizedHost(String(s[r]))
            }
        }
        return nil
    }
}
