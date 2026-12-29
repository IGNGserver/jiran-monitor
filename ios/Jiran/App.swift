import SwiftUI
import BackgroundTasks

enum Page: String, CaseIterable, Identifiable, Hashable {
    case overview, analysis, accounts, devices, more
    var id: String { rawValue }
    var symbol: String {
        switch self {
        case .overview: "house"
        case .analysis: "chart.bar"
        case .accounts: "person.crop.circle"
        case .devices: "desktopcomputer"
        case .more: "square.grid.2x2"
        }
    }
    var label: some View { Label(tr(rawValue),systemImage:symbol) }
}

@main
struct JiranApp: App {
    init() { AccountNotifications.install() }

    @State private var app = Workspace()
    @State private var updater = Updater()
    @Environment(\.scenePhase) private var phase
    @AppStorage("appearance") private var appearance = "system"
    var body: some Scene {
        WindowGroup {
            Root().environment(app).environment(updater)
                .preferredColorScheme(appearance == "system" ? nil : appearance == "dark" ? .dark : .light)
                .task(id:phase) {
                    if phase == .active { await updater.check(manual:false) }
                }
        }
        #if os(iOS)
        .onChange(of:phase) { _,value in
            if value == .background { schedule() }
        }
        .backgroundTask(.appRefresh(Self.refreshID)) {
            await schedule()
            await app.refresh()
        }
        #endif
    }
    #if os(iOS)
    static var refreshID: String { (Bundle.main.bundleIdentifier ?? "")+".refresh" }
    func schedule() {
        guard app.hub != nil else { return }
        let r = BGAppRefreshTaskRequest(identifier:Self.refreshID)
        r.earliestBeginDate = Date.now.addingTimeInterval(Double(UserDefaults.standard.object(forKey:"minutes") as? Int ?? 30)*60)
        try? BGTaskScheduler.shared.submit(r)
    }
    #endif
}

struct Root: View {
    @Environment(Workspace.self) var app
    @Environment(\.scenePhase) var phase
    @Environment(\.accessibilityReduceMotion) var reduce
    @AppStorage("currency") var currency = "USD"
    @AppStorage("motion") var motion = "system"
    var body: some View {
        Group {
            if app.hub == nil {
                NavigationStack { Settings() }
            } else {
                MainNavigation()
            }
        }
        .id(app.generation)
        .environment(\.money,app.money(currency))
        .transaction { if reduce || motion == "reduced" { $0.disablesAnimations = true } }
        .task(id:app.generation.uuidString+String(phase == .active)) {
            guard phase == .active else { return }
            await app.stream()
        }
        .task(id:app.generation.uuidString+String(phase == .active)) {
            guard phase == .active, let hub = app.hub else { return }
            await app.accounts.follow(hub)
        }
        .task(id:app.generation.uuidString+currency+String(phase == .active)) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                app.now = .now
                await app.refreshRates()
                try? await Task.sleep(for:.seconds(30))
            }
        }
        .task(id:app.generation.uuidString+String(phase == .active)+String(app.fingerprints.visible)) {
            guard phase == .active, let hub = app.hub else { return }
            await app.fingerprints.follow(hub)
        }
        .onChange(of:phase) { _,phase in
            if phase != .active { app.fingerprints.suspend() }
        }
        .task(id:app.rangeKey+app.generation.uuidString) { await app.loadRange() }
        .task(id:app.detailKey+String(app.retry)+app.generation.uuidString) { await app.loadDetail() }
    }
}

extension EnvironmentValues {
    @Entry var money = Money()
}
