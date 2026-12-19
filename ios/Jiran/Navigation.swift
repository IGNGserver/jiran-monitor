import SwiftUI

enum Route: Hashable {
    case settings, widgets, devices, limits, comparison
    case history(showCost: Bool)
    case device(String), breakdown(String, model: Bool)
    case accounts, subscriptions, pricing, projects
    case sessions(model: String = "", client: String = "", project: String = "")
}

struct SessionLink: Hashable {
    let row: Value
    static func == (lhs: Self, rhs: Self) -> Bool { lhs.row == rhs.row }
    func hash(into hasher: inout Hasher) { hasher.combine(row.sessionKey) }
}

// Lives for one connection. Resizing changes the system tab presentation,
// never the identity of a page, its stack, or an editor presented from it.
struct NavigationState {
    var page = Page.overview
    private var paths: [Page: NavigationPath] = [:]
    var analysis = "Tools"
    var search = ""

    subscript(page: Page) -> NavigationPath {
        get { paths[page] ?? NavigationPath() }
        set { paths[page] = newValue }
    }

    mutating func open(_ url: URL) {
        guard url.scheme == "jiran", let host = url.host else { return }
        switch host {
        case "quota": page = .more
        case "trend", "models":
            page = .analysis
            analysis = host == "models" ? "Models" : "Trend"
            search = ""
        case "today", "dashboard": page = .overview
        default: return
        }
        paths[page] = NavigationPath()
        if host == "quota" { paths[page]?.append(Route.limits) }
    }
}

struct MainNavigation: View {
    @Environment(\.dynamicTypeSize) private var type
    @State private var navigation = NavigationState()
    @AppStorage("haptics") private var haptics = "standard"

    var body: some View {
        tabs
            .safeAreaInset(edge: .top, spacing: 0) { ConnectionNotice() }
            .onOpenURL { navigation.open($0) }
            .sensoryFeedback(trigger:navigation.page) { _,_ in
                haptics == "off" ? nil : haptics == "enhanced" ? .impact(weight:.medium) : .selection
            }
    }

    @ViewBuilder private var tabs: some View {
        if #available(iOS 18, *) {
            TabView(selection: $navigation.page) {
                ForEach(Page.allCases) { page in
                    Tab(value: page) { stack(page) } label: { page.label(for: type) }
                }
            }
            .tabViewStyle(.sidebarAdaptable)
        } else {
            TabView(selection: $navigation.page) {
                ForEach(Page.allCases) { page in
                    stack(page).tabItem { page.label(for: type) }.tag(page)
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
                case .devices: Devices()
                case .more: More()
                }
            }
            .navigationTitle(tr(page.rawValue))
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    NavigationLink(value: Route.settings) { Label(tr("Settings"), systemImage: "gearshape") }
                        .accessibilityIdentifier("workspace.settings")
                }
            }
            .navigationDestination(for: Route.self, destination: destination)
            .navigationDestination(for: SessionLink.self) { SessionDetail(row: $0.row) }
        }
    }

    @ViewBuilder private func destination(_ route: Route) -> some View {
        switch route {
        case .settings: Settings()
        case .widgets: WidgetPreferences()
        case .devices: Devices()
        case .device(let id): DeviceDetail(id: id)
        case .limits: Limits()
        case .breakdown(let id, let model): Breakdown(id: id, model: model)
        case .comparison: ModelComparison()
        case .history(let showCost):
            Surface(wide: true) { History(showCost: showCost, useHistoryDevice: false) }.navigationTitle(tr("Trend"))
        case .sessions(let model, let client, let project): Sessions(model: model, client: client, project: project)
        case .projects: Projects()
        case .accounts: Accounts()
        case .subscriptions: Subscriptions()
        case .pricing: Pricing()
        }
    }
}
