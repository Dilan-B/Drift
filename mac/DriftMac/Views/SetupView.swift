import SwiftUI

/// The permissions Drift needs, each with its state and a way to fix it.
struct SetupView: View {
    @Environment(AppModel.self) private var model
    @State private var screenAccess = ActivitySensor.hasScreenAccess

    var body: some View {
        Form {
            Section {
                Button("Open setup guide") {
                    NotificationCenter.default.post(name: .driftShowSetupGuide, object: nil)
                }
            }
            Section("Apple Intelligence") {
                switch model.judgeAvailability {
                case .available:
                    Label("Ready. Drift checks your work with Apple's on-device model.", systemImage: "checkmark.seal.fill")
                        .foregroundStyle(DriftColor.sage)
                case .unavailable(let why):
                    Label(why, systemImage: "exclamationmark.triangle").foregroundStyle(DriftColor.clay)
                }
            }

            Section {
                if screenAccess {
                    Label("Allowed", systemImage: "checkmark.circle.fill").foregroundStyle(DriftColor.sage)
                } else {
                    Button("Allow screen reading") {
                        ActivitySensor.requestScreenAccess()
                        screenAccess = ActivitySensor.hasScreenAccess
                    }
                    Text("Without it Drift only sees which app is in front, which is rarely enough to verify a task.")
                        .font(.callout).foregroundStyle(.secondary)
                }
            } header: {
                Text("Screen Recording")
            } footer: {
                Text("Lets Drift read window titles and on-screen text during a task. It's judged on this Mac and never saved or uploaded.")
            }

            Section {
                switch model.webFilter.state {
                case .ready:
                    Label("On", systemImage: "checkmark.circle.fill").foregroundStyle(DriftColor.sage)
                case .installing:
                    ProgressView("Installing…")
                case .needsApproval:
                    Text("Open System Settings → General → Login Items & Extensions → Network Extensions and turn on Drift. Then allow the filter when macOS asks.")
                    Button("Open System Settings") {
                        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.LoginItems-Settings.extension")!)
                    }
                case .failed(let why):
                    Text(why).foregroundStyle(.red)
                    Button("Try again") { model.webFilter.install() }
                case .notInstalled:
                    Button("Turn on website blocking") { model.webFilter.install() }
                }
            } header: {
                Text("Website blocking")
            } footer: {
                Text("A content filter that stops the sites you block, in every browser, until you've earned time. It looks only at site names.")
            }

            Section("Account") {
                LabeledContent("Plan", value: model.isPro ? "Pro" : "Free")
                LabeledContent("XP", value: "\(model.totalXp)")
                LabeledContent("Build", value: AppConfig.isAppStore ? "Mac App Store" : "Direct download")
                Button("Sign out") { Task { await model.signOut() } }
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Setup")
        .onAppear { screenAccess = ActivitySensor.hasScreenAccess }
    }
}

struct SettingsView: View {
    var body: some View { SetupView() }
}
