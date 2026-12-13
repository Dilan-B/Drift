import SwiftUI

@main
struct DriftMacApp: App {
    @State private var model = AppModel()

    var body: some Scene {
        Window("Drift", id: "main") {
            RootView()
                .environment(model)
                .frame(minWidth: 720, minHeight: 580)
                .tint(DriftColor.sage)
        }
        .windowResizability(.contentMinSize)
        .commands {
            CommandGroup(after: .appInfo) {
                // The App Store updates its own apps; only the download needs this.
                if !AppConfig.isAppStore {
                    Button("Check for Updates…") {
                        Task { await DirectDistribution.checkForUpdate(userInitiated: true) }
                    }
                }
            }
        }

        MenuBarExtra {
            MenuBarView().environment(model)
        } label: {
            Image(systemName: model.focus?.isActive == true ? "leaf.fill" : "leaf")
            if model.auth == .signedIn {
                Text(Format.minutes(model.balanceSeconds))
            }
        }
        .menuBarExtraStyle(.window)

        Settings {
            SettingsView().environment(model).frame(width: 520, height: 420)
        }
    }
}

enum DriftColor {
    static let sage = Color(red: 0x3E / 255, green: 0x6B / 255, blue: 0x4E / 255)
    static let sageLo = Color(red: 0xE4 / 255, green: 0xEC / 255, blue: 0xE0 / 255)
    static let clay = Color(red: 0xB0 / 255, green: 0x76 / 255, blue: 0x4E / 255)
    static let ink = Color(red: 0x1A / 255, green: 0x28 / 255, blue: 0x20 / 255)
}

enum Format {
    static func minutes(_ seconds: Int) -> String {
        let m = Int((Double(max(0, seconds)) / 60).rounded(.up))
        return m >= 60 ? "\(m / 60)h \(m % 60)m" : "\(m)m"
    }
}
