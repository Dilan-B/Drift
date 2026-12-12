import SwiftUI
import UniformTypeIdentifiers

struct BlocklistView: View {
    @Environment(AppModel.self) private var model
    @State private var site = ""

    var body: some View {
        Form {
            Section {
                ForEach(model.blocklist) { item in
                    HStack {
                        Image(systemName: item.kind == .app ? "app" : "globe")
                        Text(item.name)
                        if item.kind == .app { Text(item.key).font(.caption).foregroundStyle(.secondary) }
                        Spacer()
                        Button(role: .destructive) { model.removeBlockItem(item) } label: { Image(systemName: "minus.circle") }
                            .buttonStyle(.borderless)
                    }
                }
                if model.blocklist.isEmpty {
                    Text("Nothing yet. These stay blocked until you've earned time.").foregroundStyle(.secondary)
                }
            } header: {
                Text("Always blocked")
            } footer: {
                if !model.isPro {
                    Text("The free plan blocks up to \(FreeTier.blockLimit) apps and sites. Pro is unlimited.")
                }
            }

            Section("Add") {
                HStack {
                    TextField("Website, e.g. youtube.com", text: $site).onSubmit(addSite)
                    Button("Add site", action: addSite).disabled(!model.canAddBlockItem)
                }
                Button("Choose an app…", action: chooseApp).disabled(!model.canAddBlockItem)
            }

            if !model.aiBlocked.isEmpty {
                Section {
                    ForEach(model.aiBlocked) { item in
                        Label(item.name, systemImage: item.kind == .app ? "sparkles" : "globe")
                    }
                } header: {
                    Text("Off task right now")
                } footer: {
                    Text("Apple's on-device model flagged these as unrelated to your current task. They're blocked until the task ends, unless you have earned time.")
                }
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Blocked")
    }

    private func addSite() {
        guard let host = FilterShared.normalizedHost(site) else { return }
        model.addBlockItem(BlockItem(kind: .site, key: host, name: host))
        site = ""
    }

    private func chooseApp() {
        let panel = NSOpenPanel()
        panel.directoryURL = URL(fileURLWithPath: "/Applications")
        panel.allowedContentTypes = [.applicationBundle]
        panel.allowsMultipleSelection = false
        guard panel.runModal() == .OK, let url = panel.url, let bundle = Bundle(url: url),
              let id = bundle.bundleIdentifier else { return }
        let name = FileManager.default.displayName(atPath: url.path).replacingOccurrences(of: ".app", with: "")
        model.addBlockItem(BlockItem(kind: .app, key: id, name: name))
    }
}
