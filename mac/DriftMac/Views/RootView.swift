import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model
    @State private var section: Section? = .today
    @State private var showGuide = false

    enum Section: String, CaseIterable, Identifiable {
        case today = "Today", blocked = "Blocked", setup = "Setup"
        var id: String { rawValue }
        var icon: String {
            switch self { case .today: "checklist"; case .blocked: "hand.raised"; case .setup: "gearshape.2" }
        }
    }

    var body: some View {
        @Bindable var model = model
        Group {
            switch model.auth {
            case .loading:
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            case .signedOut:
                SignInView()
            case .signedIn:
                NavigationSplitView {
                    List(Section.allCases, selection: $section) { s in
                        Label(s.rawValue, systemImage: s.icon).tag(s)
                    }
                    .navigationSplitViewColumnWidth(min: 170, ideal: 190)
                    .safeAreaInset(edge: .bottom) { BalanceCard().padding(12) }
                } detail: {
                    switch section ?? .today {
                    case .today: TodayView()
                    case .blocked: BlocklistView()
                    case .setup: SetupView()
                    }
                }
            }
        }
        .sheet(isPresented: $showGuide) { SetupGuideView() }
        .onOpenURL { model.handle(url: $0) }
        .task { RootView.runLaunchChecksOnce() }
        .task(id: model.auth == .signedIn) {
            // Read the filter's real state before deciding, or an installed,
            // enabled filter looks missing and the guide reopens every launch.
            guard model.auth == .signedIn else { return }
            await model.webFilter.refresh()
            // Some checks (the on-device model above all) report "not ready"
            // for a moment after launch. Only open the guide if something is
            // still missing after a few seconds.
            for _ in 0..<6 {
                if !model.needsSetup { return }
                try? await Task.sleep(for: .seconds(1))
                await model.webFilter.refresh()
            }
            if model.needsSetup { showGuide = true }
        }
        .onReceive(NotificationCenter.default.publisher(for: .driftShowSetupGuide)) { _ in showGuide = true }
        .alert("Drift", isPresented: Binding(get: { model.errorMessage != nil },
                                              set: { if !$0 { model.errorMessage = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.errorMessage ?? "")
        }
    }
}

struct BalanceCard: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("SCREEN TIME").font(.caption2.weight(.semibold)).tracking(1).foregroundStyle(.secondary)
            Text(Format.minutes(model.balanceSeconds))
                .font(.system(size: 28, weight: .semibold, design: .serif))
                .foregroundStyle(model.balanceSeconds > 0 ? DriftColor.sage : .secondary)
            Text(model.balanceSeconds > 0 ? "Available now" : "Finish a task to earn time")
                .font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(DriftColor.sageLo.opacity(0.5), in: RoundedRectangle(cornerRadius: 12))
    }
}

extension RootView {
    @MainActor private static var launchChecksDone = false
    @MainActor static func runLaunchChecksOnce() {
        guard !launchChecksDone else { return }
        launchChecksDone = true
        DirectDistribution.launchChecks()
    }
}
