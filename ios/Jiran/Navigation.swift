import SwiftUI

enum Route: Hashable {
    case settings, widgets, devices, limits, comparison
    case device(String), breakdown(String, model: Bool)
    case pricing, projects, fingerprints
    case sessions(model: String = "", client: String = "", project: String = "")
}

struct SessionLink: Hashable {
    let row: Value
    static func == (lhs: Self, rhs: Self) -> Bool { lhs.row == rhs.row }
    func hash(into hasher: inout Hasher) { hasher.combine(row.sessionKey) }
}

struct AccountEditorID: Identifiable, Equatable {
    let id: String
}

// Lives for one connection. Resizing changes the system tab presentation,
// never the identity of a page, its stack, or an editor presented from it.
struct NavigationState {
    var page = Page.overview
    private var paths: [Page: NavigationPath] = [:]
    var accountEditor: AccountEditorID?
    var health = false
    var analysis = "Tools"
    var search = ""

    subscript(page: Page) -> NavigationPath {
        get { paths[page] ?? NavigationPath() }
        set { paths[page] = newValue }
    }

    mutating func configure(_ id: String) {
        guard accountEditor == nil, (try? Hub.accountSegment(id)) != nil else { return }
        page = .accounts
        health = false
        paths[page] = NavigationPath()
        accountEditor = AccountEditorID(id: id)
    }

    mutating func open(_ url: URL) {
        guard url.scheme == "jiran", let host = url.host else { return }
        switch host {
        case "accounts", "quota", "fingerprints":
            page = .accounts
            health = host == "quota"
            paths[page] = NavigationPath()
            if host == "fingerprints" { paths[page]?.append(Route.fingerprints) }
            return
        case "trend", "models":
            page = .analysis
            analysis = host == "models" ? "Models" : "Trend"
            search = ""
        case "today", "dashboard": page = .overview
        default: return
        }
        paths[page] = NavigationPath()
    }
}

struct MainNavigation: View {
    @Environment(Workspace.self) private var app
    @State private var navigation = NavigationState()
    @AppStorage("haptics") private var haptics = "standard"

    var body: some View {
        tabs
            .tint(JiranBrand.selection)
            .safeAreaInset(edge: .top, spacing: 0) {
                VStack(spacing: 0) {
                    ConnectionNotice()
                    if navigation.page != .accounts, let alert = app.accounts.alerts.first {
                        Button { navigation.configure(alert.accountId) } label: {
                            Label(tr("probe_warning"), systemImage: "exclamationmark.triangle.fill")
                                .font(.subheadline).padding(8)
                        }
                    }
                }
            }
            .onChange(of: AccountNotifications.shared.target, initial: true) { _, id in
                guard let id else { return }
                navigation.configure(id)
                AccountNotifications.shared.target = nil
            }
            .onOpenURL { navigation.open($0) }
            .sensoryFeedback(trigger:navigation.page) { _,_ in
                haptics == "off" ? nil : haptics == "enhanced" ? .impact(weight:.medium) : .selection
            }
    }

    @ViewBuilder private var tabs: some View {
        if #available(iOS 18, *) {
            TabView(selection: $navigation.page) {
                ForEach(Page.allCases) { page in
                    Tab(value: page) { stack(page) } label: { page.label }
                }
            }
            .tabViewStyle(.sidebarAdaptable)
        } else {
            TabView(selection: $navigation.page) {
                ForEach(Page.allCases) { page in
                    stack(page).tabItem { page.label }.tag(page)
                }
            }
        }
    }

    private func stack(_ page: Page) -> some View {
        NavigationStack(path: $navigation[page]) {
            Group {
                switch page {
                case .overview: Overview()
                case .analysis: Analysis(tab: $navigation.analysis, search: $navigation.search)
                case .accounts: Accounts(health: $navigation.health, editor: $navigation.accountEditor)
                case .devices: Devices()
                case .more: More()
                }
            }
            .tint(nil)
            .navigationTitle(tr(page.rawValue))
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    NavigationLink(value: Route.settings) { Label(tr("Settings"), systemImage: "gearshape") }
                        .foregroundStyle(.primary)
                        .accessibilityIdentifier("workspace.settings")
                }
            }
            .navigationDestination(for: Route.self) { destination($0).tint(nil) }
            .navigationDestination(for: SessionLink.self) { SessionDetail(row: $0.row).tint(nil) }
        }
        // Keep the system back button neutral. Page controls above reset
        // their own tint so the navigation color never recolors a form.
        .tint(.primary)
    }

    @ViewBuilder private func destination(_ route: Route) -> some View {
        switch route {
        case .settings: Settings()
        case .widgets: WidgetPreferences()
        case .devices: Devices()
        case .device(let id): DeviceDetail(id: id)
        case .limits: Limits().navigationTitle(tr("Quota"))
        case .breakdown(let id, let model): Breakdown(id: id, model: model)
        case .comparison: ModelComparison()
        case .sessions(let model, let client, let project): Sessions(model: model, client: client, project: project)
        case .projects: Projects()
        case .pricing: Pricing()
        case .fingerprints: FingerprintManager()
        }
    }
}
