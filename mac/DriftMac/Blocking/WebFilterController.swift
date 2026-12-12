import Foundation
import NetworkExtension
import SystemExtensions
import Observation
import os

/// Installs the DriftMacFilter system extension and keeps its rules current.
///
/// macOS asks the user once to allow the extension (System Settings → General
/// → Login Items & Extensions) and once to allow the content filter. After
/// that, rule changes are silent. System extensions only activate when the app
/// runs from /Applications.
@MainActor
@Observable
final class WebFilterController: NSObject {
    enum State: Equatable { case notInstalled, needsApproval, installing, ready, failed(String) }

    private(set) var state: State = .notInstalled

    @ObservationIgnored private let log = Logger(subsystem: "com.sanghani.drift.mac", category: "filter")
    @ObservationIgnored private var lastApplied: (hosts: [String], enforce: Bool)?
    /// Called whenever the filter becomes ready, however that happened (this
    /// launch's activation, or approval finished in System Settings and seen
    /// by refresh()). The owner pushes the real rules from here.
    @ObservationIgnored var onReady: (() -> Void)?

    func install() {
        state = .installing
        let request = OSSystemExtensionRequest.activationRequest(
            forExtensionWithIdentifier: AppConfig.filterBundleID, queue: .main)
        request.delegate = self
        OSSystemExtensionManager.shared.submitRequest(request)
    }

    /// Checks for an existing, enabled filter configuration from a past launch.
    func refresh() async {
        let manager = NEFilterManager.shared()
        try? await manager.loadFromPreferences()
        if manager.providerConfiguration != nil && manager.isEnabled, state != .ready {
            state = .ready
            lastApplied = nil
            onReady?()
        }
    }

    /// Pushes the blocked hosts and whether to enforce them. No-op if unchanged.
    func apply(hosts: [String], enforce: Bool) async {
        guard state == .ready else { return }
        let sorted = Array(Set(hosts)).sorted()
        if let last = lastApplied, last.hosts == sorted, last.enforce == enforce { return }

        let manager = NEFilterManager.shared()
        do {
            try await manager.loadFromPreferences()
            let config = manager.providerConfiguration ?? NEFilterProviderConfiguration()
            config.filterSockets = true
            config.filterPackets = false
            config.vendorConfiguration = [
                FilterShared.blockedHostsKey: sorted,
                FilterShared.enforceKey: enforce,
            ]
            manager.providerConfiguration = config
            manager.localizedDescription = "Drift"
            manager.isEnabled = true
            try await manager.saveToPreferences()
            lastApplied = (sorted, enforce)
        } catch {
            log.error("filter save failed: \(error.localizedDescription, privacy: .public)")
            state = .failed("Couldn't update the website filter. Check System Settings → Network → Filters.")
        }
    }

    /// First activation: save an enabled configuration (this is what makes
    /// macOS ask "Allow Drift to filter network content?"), then hand over to
    /// the owner for the real rules. Never leave the empty rules standing.
    private func enableFilter() {
        Task {
            let manager = NEFilterManager.shared()
            do {
                try await manager.loadFromPreferences()
                if manager.providerConfiguration == nil {
                    let config = NEFilterProviderConfiguration()
                    config.filterSockets = true
                    config.filterPackets = false
                    manager.providerConfiguration = config
                }
                manager.localizedDescription = "Drift"
                manager.isEnabled = true
                try await manager.saveToPreferences()
            } catch {
                log.error("filter enable failed: \(error.localizedDescription, privacy: .public)")
            }
            await refresh()
        }
    }
}

extension WebFilterController: OSSystemExtensionRequestDelegate {
    nonisolated func request(_ request: OSSystemExtensionRequest,
                             actionForReplacingExtension existing: OSSystemExtensionProperties,
                             withExtension ext: OSSystemExtensionProperties) -> OSSystemExtensionRequest.ReplacementAction {
        .replace
    }

    nonisolated func requestNeedsUserApproval(_ request: OSSystemExtensionRequest) {
        Task { @MainActor in self.state = .needsApproval }
    }

    nonisolated func request(_ request: OSSystemExtensionRequest,
                             didFinishWithResult result: OSSystemExtensionRequest.Result) {
        Task { @MainActor in self.enableFilter() }
    }

    nonisolated func request(_ request: OSSystemExtensionRequest, didFailWithError error: Error) {
        Task { @MainActor in
            let hint = Bundle.main.bundlePath.hasPrefix("/Applications")
                ? error.localizedDescription
                : "Move Drift to the Applications folder, then try again."
            self.state = .failed(hint)
        }
    }
}
