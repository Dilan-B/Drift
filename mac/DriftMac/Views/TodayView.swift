import SwiftUI

struct TodayView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let focus = model.focus { FocusPanel(session: focus).padding(20) }
            if case .unavailable(let why) = model.judgeAvailability {
                Label(why, systemImage: "sparkles")
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 20).padding(.top, 14)
            }

            List {
                Section {
                    ForEach(model.tasks.filter { !$0.done }) { task in TaskRow(task: task) }
                    if model.tasks.filter({ !$0.done }).isEmpty {
                        Text("No open tasks. Add one, then start it. Drift watches the work on this Mac and pays you in screen time when it's done.")
                            .foregroundStyle(.secondary).padding(.vertical, 8)
                    }
                } header: {
                    HStack {
                        Text("To do")
                        Spacer()
                        if let left = model.freeTasksLeft {
                            Text("\(left) of \(model.freeDailyTasks) free tasks left today").foregroundStyle(.secondary)
                        }
                    }
                }
                let done = model.tasks.filter(\.done)
                if !done.isEmpty {
                    Section("Done today") {
                        ForEach(done) { task in TaskRow(task: task) }
                    }
                }
            }
        }
        .navigationTitle("Today")
        .toolbar {
            Button { adding = true } label: { Label("Add task", systemImage: "plus") }
                .keyboardShortcut("n")
            Button { Task { await model.refresh() } } label: { Label("Refresh", systemImage: "arrow.clockwise") }
        }
        .sheet(isPresented: $adding) { AddTaskSheet() }
    }
}

struct TaskRow: View {
    @Environment(AppModel.self) private var model
    let task: DriftTask

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: task.done ? "checkmark.circle.fill" : "circle")
                .foregroundStyle(task.done ? DriftColor.sage : .secondary)
                .font(.title3)
            VStack(alignment: .leading, spacing: 2) {
                Text(task.title).strikethrough(task.done, color: .secondary)
                Text("\(task.minutes) min · earns \(task.credits)m · \(task.category.capitalized)")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            if !task.done {
                let running = model.focus?.task.id == task.id && model.focus?.isActive == true
                Button(running ? "Working…" : "Start") { model.startFocus(on: task) }
                    .buttonStyle(.borderedProminent)
                    .disabled(model.focus?.isActive == true)
            }
        }
        .padding(.vertical, 4)
        .contextMenu {
            if !task.done {
                Button("Delete", role: .destructive) { Task { await model.deleteTask(task) } }
            }
        }
    }
}

struct AddTaskSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var minutes = 30
    @State private var category: TaskCategory = .work
    @State private var saving = false

    var body: some View {
        let preview = Rewards.freeTierCredits(minutes: minutes)
        VStack(alignment: .leading, spacing: 16) {
            Text("New task").font(.title2.weight(.semibold))
            TextField("What will you do? e.g. Write history essay intro", text: $title)
                .textFieldStyle(.roundedBorder)
            Picker("Length", selection: $minutes) {
                ForEach([15, 30, 45, 60, 90, 120], id: \.self) { Text("\($0) min").tag($0) }
            }
            Picker("Category", selection: $category) {
                ForEach(TaskCategory.onMac) { Text($0.label).tag($0) }
            }
            HStack(spacing: 24) {
                VStack(alignment: .leading) {
                    Text("EARNS").font(.caption2).foregroundStyle(.secondary)
                    Text(model.isPro ? "AI" : "\(preview.credits)m").font(.title.weight(.semibold)).foregroundStyle(DriftColor.sage)
                }
                VStack(alignment: .leading) {
                    Text("XP").font(.caption2).foregroundStyle(.secondary)
                    Text(model.isPro ? "AI" : "+\(preview.xp)").font(.title.weight(.semibold)).foregroundStyle(DriftColor.clay)
                }
            }
            if model.isPro {
                Text("Pro: Drift's AI prices the task when you add it, like on iPhone.")
                    .font(.callout).foregroundStyle(.secondary)
            }
            Text("Apple's on-device model checks your screen while you work. It needs about \(Rewards.requiredOnTaskSeconds(minutes: minutes) / 60) focused minutes. Nothing leaves your Mac.")
                .font(.callout).foregroundStyle(.secondary)
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                Button("Add") {
                    saving = true
                    Task { @MainActor in
                        if await model.addTask(title: title, category: category, minutes: minutes) { dismiss() }
                        saving = false
                    }
                }
                .buttonStyle(.borderedProminent)
                .keyboardShortcut(.defaultAction)
                .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || saving)
            }
        }
        .padding(24)
        .frame(width: 440)
    }
}

struct FocusPanel: View {
    @Environment(AppModel.self) private var model
    let session: FocusSession

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label(session.task.title, systemImage: "leaf.fill").font(.headline)
                Spacer()
                switch session.phase {
                case .starting, .working, .checking:
                    Button("End") { model.endFocus() }
                default:
                    Button("Close") { model.dismissFocus() }
                }
            }
            ProgressView(value: session.progress)
            switch session.phase {
            case .starting:
                Text("Starting…").foregroundStyle(.secondary)
            case .working:
                Text("\(session.onTaskSeconds / 60) of \(session.requiredSeconds / 60) focused minutes"
                     + (session.lastVerdict.map { $0.onTask ? " · on task" : " · off task: \($0.activity)" } ?? ""))
                    .foregroundStyle(.secondary)
                if let note = session.completionNote {
                    Text(note).font(.callout).foregroundStyle(.secondary)
                }
            case .checking:
                Text("Checking your work…").foregroundStyle(.secondary)
            case .done(let credits, let message):
                Text("Done. +\(credits)m screen time. \(message)").foregroundStyle(DriftColor.sage)
            case .failed(let why):
                Text(why).foregroundStyle(.red)
            }
        }
        .padding(16)
        .background(DriftColor.sageLo.opacity(0.45), in: RoundedRectangle(cornerRadius: 14))
    }
}
