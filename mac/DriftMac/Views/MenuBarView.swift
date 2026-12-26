import SwiftUI

struct MenuBarView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if model.auth == .signedIn {
                BalanceCard()
                if let focus = model.focus {
                    FocusPanel(session: focus)
                } else if let next = model.tasks.first(where: { !$0.done }) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Next up").font(.caption).foregroundStyle(.secondary)
                        TaskRow(task: next)
                    }
                }
            } else {
                Text("Sign in to Drift to start earning time.")
            }
            Divider()
            HStack {
                Button("Open Drift") {
                    openWindow(id: "main")
                    NSApp.activate()
                }
                Spacer()
                Button("Quit") { NSApp.terminate(nil) }
            }
        }
        .padding(14)
        .frame(width: 320)
    }
}
