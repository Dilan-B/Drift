import SwiftUI

struct ShieldView: View {
    let target: BlockItem
    let reason: ShieldReason
    let actions: ShieldActions

    var body: some View {
        ZStack {
            Rectangle().fill(.ultraThickMaterial)
            VStack(spacing: 16) {
                Image(systemName: "leaf.fill").font(.system(size: 44)).foregroundStyle(DriftColor.sage)
                Text("\(target.name) is blocked").font(.system(size: 30, weight: .semibold, design: .serif))
                Group {
                    switch reason {
                    case .listed:
                        Text("You have no screen time left. Finish a task to earn some.")
                    case .offTask(let task):
                        Text("This doesn't look like part of “\(task)”. Finish the task, or use earned time.")
                    }
                }
                .font(.title3).foregroundStyle(.secondary).multilineTextAlignment(.center)

                HStack(spacing: 12) {
                    Button("Back to work", action: actions.backToWork)
                        .buttonStyle(.borderedProminent).controlSize(.large)
                    if let allow = actions.allowForTask {
                        Button("It's for my task", action: allow).controlSize(.large)
                    }
                }
                .padding(.top, 8)
            }
            .frame(maxWidth: 520)
            .padding(40)
        }
        .ignoresSafeArea()
    }
}
