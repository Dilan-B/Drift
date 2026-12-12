import AppKit
import SwiftUI

/// First-run walkthrough of every permission Drift needs, in order, each with
/// its live state and the exact thing to click. Shown after sign-in whenever
/// a step is missing; also reachable from Setup.
struct SetupGuideView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var screenAccess = ActivitySensor.hasScreenAccess
    @State private var askedForScreen = false
    @State private var blockedSite = ""
    private let poll = Timer.publish(every: 2, on: .main, in: .common).autoconnect()

    private var aiReady: Bool { model.judgeAvailability == .available }
    private var filterReady: Bool { model.webFilter.state == .ready }
    private var allDone: Bool { aiReady && screenAccess && filterReady }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Set up Drift").font(.system(size: 26, weight: .semibold, design: .serif))
                Text("Three permissions, about two minutes. macOS asks for each one itself. Drift can't click Allow for you.")
                    .foregroundStyle(.secondary)
            }
            .padding(24)

            ScrollView {
                VStack(spacing: 14) {
                    step(1, "Apple Intelligence", done: aiReady) {
                        if case .unavailable(let why) = model.judgeAvailability {
                            Text(why)
                            Button("Open Apple Intelligence settings") {
                                open("x-apple.systempreferences:com.apple.Siri-Settings.extension")
                            }
                        } else {
                            Text("On. Drift checks your work with Apple's on-device model.")
                        }
                    }

                    step(2, "Screen Recording", done: screenAccess) {
                        if screenAccess {
                            Text("Allowed.")
                        } else {
                            Text("Lets Drift read window titles and on-screen text during a task. It's judged on this Mac and never saved or uploaded.")
                            if !askedForScreen {
                                Button("Allow screen reading") {
                                    askedForScreen = true
                                    ActivitySensor.requestScreenAccess()
                                }
                                .buttonStyle(.borderedProminent)
                            } else {
                                instructions([
                                    "In the window that opened, click **Open System Settings**. If nothing opened, use the button below.",
                                    "Under **Screen & System Audio Recording**, turn **Drift** on.",
                                    "macOS asks to quit Drift. Click **Quit & Reopen**, or **Later** and then the reopen button here.",
                                ])
                                HStack {
                                    Button("Open Screen Recording settings") {
                                        open("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
                                    }
                                    Button("Quit & Reopen Drift", action: relaunch)
                                }
                            }
                        }
                    }

                    step(3, "Website blocking", done: filterReady) {
                        switch model.webFilter.state {
                        case .ready:
                            Text("On. Sites you block are stopped in every browser until you've earned time.")
                        case .notInstalled:
                            Text("Installs a content filter that looks only at site names.")
                            if !Bundle.main.bundlePath.hasPrefix("/Applications") {
                                Text("Drift must be in your Applications folder for this step.").foregroundStyle(DriftColor.clay)
                            }
                            Button("Turn on website blocking") { model.webFilter.install() }
                                .buttonStyle(.borderedProminent)
                        case .installing:
                            ProgressView("Waiting for macOS…").controlSize(.small)
                        case .needsApproval:
                            instructions([
                                "macOS says a system extension was blocked. Click **Open System Settings** in that alert, or use the button below.",
                                "In **Login Items & Extensions**, find **Network Extensions** and turn **Drift** on. Enter your password if asked.",
                                "macOS then asks whether Drift may filter network content. Click **Allow**.",
                            ])
                            Button("Open Login Items & Extensions") {
                                open("x-apple.systempreferences:com.apple.LoginItems-Settings.extension")
                            }
                        case .failed(let why):
                            Text(why).foregroundStyle(.red)
                            Button("Try again") { model.webFilter.install() }
                        }
                    }

                    if allDone {
                        step(4, "Block something (optional)", done: !model.blocklist.isEmpty) {
                            Text("Pick a site that steals your time. It stays blocked until you've earned screen time.")
                            HStack {
                                TextField("e.g. youtube.com", text: $blockedSite).textFieldStyle(.roundedBorder)
                                Button("Block") {
                                    if let host = FilterShared.normalizedHost(blockedSite) {
                                        model.addBlockItem(BlockItem(kind: .site, key: host, name: host))
                                        blockedSite = ""
                                    }
                                }
                                .disabled(!model.canAddBlockItem)
                            }
                        }
                    }
                }
                .padding(.horizontal, 24)
            }

            HStack {
                if !allDone { Text("You can finish this later from Setup.").font(.callout).foregroundStyle(.secondary) }
                Spacer()
                Button(allDone ? "Start using Drift" : "Later") { dismiss() }
                    .buttonStyle(.borderedProminent)
                    .keyboardShortcut(allDone ? .defaultAction : .cancelAction)
            }
            .padding(24)
        }
        .frame(width: 560, height: 500)
        .onReceive(poll) { _ in
            screenAccess = ActivitySensor.hasScreenAccess
            Task { await model.webFilter.refresh() }
        }
    }

    @ViewBuilder
    private func step<Content: View>(_ n: Int, _ title: String, done: Bool,
                                     @ViewBuilder content: () -> Content) -> some View {
        HStack(alignment: .top, spacing: 14) {
            ZStack {
                Circle().fill(done ? DriftColor.sage : Color.secondary.opacity(0.2)).frame(width: 28, height: 28)
                if done {
                    Image(systemName: "checkmark").font(.caption.weight(.bold)).foregroundStyle(.white)
                } else {
                    Text("\(n)").font(.callout.weight(.semibold))
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                Text(title).font(.headline)
                content().font(.callout)
            }
            Spacer(minLength: 0)
        }
        .padding(16)
        .background(done ? DriftColor.sageLo.opacity(0.35) : Color.secondary.opacity(0.08),
                    in: RoundedRectangle(cornerRadius: 12))
    }

    private func instructions(_ lines: [String]) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(lines.enumerated()), id: \.offset) { i, line in
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text("\(i + 1).").foregroundStyle(.secondary)
                    Text(.init(line))
                }
            }
        }
    }

    private func open(_ url: String) {
        if let u = URL(string: url) { NSWorkspace.shared.open(u) }
    }

    /// Screen Recording only takes effect in a fresh process.
    private func relaunch() {
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: config) { _, _ in
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
    }
}
