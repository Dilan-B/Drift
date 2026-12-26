import Foundation
import NetworkExtension
import os

/// Blocks the user's chosen websites while they have no earned time.
///
/// Rules arrive through `filterConfiguration.vendorConfiguration` (see
/// FilterShared). Only the hostname of each new flow is examined; nothing is
/// logged or stored, and no traffic content is read.
final class FilterDataProvider: NEFilterDataProvider {
    private let log = Logger(subsystem: "com.sanghani.drift.mac.filter", category: "filter")

    override func startFilter(completionHandler: @escaping (Error?) -> Void) {
        // Ask to see every outbound TCP/UDP flow; decisions are made per flow.
        let rule = NEFilterRule(networkRule: NENetworkRule(
            remoteNetworkEndpoint: nil, remotePrefix: 0, localNetworkEndpoint: nil, localPrefix: 0,
            protocol: .any, direction: .outbound), action: .filterData)
        let settings = NEFilterSettings(rules: [rule], defaultAction: .allow)
        nonisolated(unsafe) let done = completionHandler
        let log = self.log
        apply(settings) { error in
            if let error { log.error("apply settings failed: \(error.localizedDescription, privacy: .public)") }
            done(error)
        }
    }

    override func stopFilter(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        completionHandler()
    }

    override func handleNewFlow(_ flow: NEFilterFlow) -> NEFilterNewFlowVerdict {
        let config = filterConfiguration.vendorConfiguration ?? [:]
        guard (config[FilterShared.enforceKey] as? Bool) == true,
              let rules = config[FilterShared.blockedHostsKey] as? [String], !rules.isEmpty
        else { return .allow() }

        var host = flow.url?.host
        if host == nil, let socket = flow as? NEFilterSocketFlow {
            host = socket.remoteHostname
        }
        guard let host, FilterShared.isBlocked(host: host, rules: rules) else { return .allow() }
        return .drop()
    }
}
