import AppKit
import SwiftUI

/// The screen a blocked app hits: a full-screen panel over the app, which is
/// also hidden. A panel rather than only hide() because the App Store build is
/// sandboxed and can't rely on controlling other apps.
@MainActor
final class ShieldController {
    private var panel: NSPanel?
    private(set) var shieldedTarget: BlockItem?

    var isShowing: Bool { panel != nil }

    func show(target: BlockItem, reason: ShieldReason, actions: ShieldActions) {
        if shieldedTarget == target, panel != nil { return }
        hide()
        shieldedTarget = target

        let screen = NSScreen.main ?? NSScreen.screens.first
        let frame = screen?.frame ?? .init(x: 0, y: 0, width: 1440, height: 900)
        let panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel],
                            backing: .buffered, defer: false)
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hidesOnDeactivate = false
        panel.contentView = NSHostingView(rootView: ShieldView(target: target, reason: reason, actions: actions))
        panel.setFrame(frame, display: true)
        panel.orderFrontRegardless()
        self.panel = panel
    }

    func hide() {
        panel?.orderOut(nil)
        panel = nil
        shieldedTarget = nil
    }
}

enum ShieldReason {
    /// On the user's own list.
    case listed
    /// Flagged by the on-device model as unrelated to the running task.
    case offTask(task: String)
}

struct ShieldActions {
    var backToWork: () -> Void
    /// Only offered for AI blocks: the user says the model got it wrong.
    var allowForTask: (() -> Void)?
}
