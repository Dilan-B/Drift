import Foundation

/// The user's always-blocked apps and sites, kept on this Mac per account.
///
/// Not in public.blocked_apps yet: the iPhone app's syncBlockedApps()
/// soft-removes every row its own list doesn't hold, so Mac entries stored
/// there would be deleted on the phone's next sync. Moving this server-side
/// needs that function to ignore Mac rows first.
struct BlockListStore {
    let userId: UUID

    private var key: String { "drift.mac.blocklist.\(userId.uuidString)" }

    func load() -> [BlockItem] {
        guard let data = UserDefaults.standard.data(forKey: key),
              let items = try? JSONDecoder().decode([BlockItem].self, from: data) else { return [] }
        return items
    }

    func save(_ items: [BlockItem]) {
        if let data = try? JSONEncoder().encode(items) { UserDefaults.standard.set(data, forKey: key) }
    }
}
