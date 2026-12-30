import SwiftUI

enum Page: String, Identifiable, Hashable {
    case overview, analysis, devices, more
    case limits = "Quota", sessions = "Sessions", projects = "Projects"
    case accounts, pricing, fingerprints
    case widgets = "Widgets", settings = "Settings"

    static let primary: [Page] = [.overview, .analysis, .accounts, .devices]
    static let phoneTabs: [Page] = primary + [.more]
    var id: String { rawValue }

    var symbol: String {
        switch self {
        case .overview: "house"
        case .analysis: "chart.bar"
        case .devices: "desktopcomputer"
        case .more: "slider.horizontal.3"
        case .widgets: "square.grid.2x2"
        case .limits: "gauge.with.dots.needle.67percent"
        case .sessions: "text.bubble"
        case .projects: "folder"
        case .accounts: "person.crop.circle"
        case .pricing: "tag"
        case .fingerprints: "point.3.connected.trianglepath.dotted"
        case .settings: "gearshape"
        }
    }

    func label(for type: DynamicTypeSize) -> some View {
        // Leave room for the title at accessibility sizes on iPadOS 27.
        let icon = self == .overview && type.isAccessibilitySize ? "gauge.with.dots.needle.50percent" : symbol
        return Label(tr(rawValue), systemImage: icon)
    }
}

enum PageGroup: String, CaseIterable, Identifiable {
    case usage = "Usage details", hub = "Hub management", local = "On this device"
    var id: String { rawValue }
    var pages: [Page] {
        switch self {
        case .usage: [.sessions, .projects]
        case .hub: [.pricing]
        case .local: [.widgets, .settings]
        }
    }
}

extension EnvironmentValues {
    @Entry var pageSelection: Binding<Page>?
    @Entry var quotaHealth: Binding<Bool>?
    @Entry var hasGroupedTabs = false
}

// Select an existing tab for peers. Secondary pages on a phone and
// contextual details still push onto the originating stack.
struct PageShortcut<Label: View>: View {
    @Environment(\.pageSelection) private var selection
    @Environment(\.hasGroupedTabs) private var grouped
    @Environment(\.quotaHealth) private var health
    let page: Page
    @ViewBuilder let label: () -> Label

    var body: some View {
        if let selection, page == .limits || page == .accounts {
            Button {
                health?.wrappedValue = page == .limits
                selection.wrappedValue = .accounts
            } label: { label() }
        } else if let selection, grouped || Page.primary.contains(page) {
            Button { selection.wrappedValue = page } label: { label() }
        } else {
            NavigationLink(value: page, label: label)
        }
    }
}

extension Workspace {
    var quotaReviewCount: Int {
        stats["limits"]["providers"].rows.filter(QuotaScope.attention.includes).count
    }
}

struct More: View {
    @Environment(\.dynamicTypeSize) private var type
    var body: some View {
        List {
            ForEach(PageGroup.allCases) { group in
                Section(tr(group.rawValue)) {
                    ForEach(group.pages) { page in
                        NavigationLink(value: page) { page.label(for: type) }
                            .accessibilityIdentifier("more." + page.rawValue)
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(JiranPalette.canvas)
    }
}

enum Route: Hashable {
    case comparison, fingerprints
    case history(showCost: Bool)
    case device(String), breakdown(String, model: Bool)
    case sessions(model: String = "", client: String = "", project: String = "")
}

struct SessionLink: Hashable {
    let row: Value
    static func == (lhs: Self, rhs: Self) -> Bool { lhs.row == rhs.row }
    func hash(into hasher: inout Hasher) { hasher.combine(row.sessionKey) }
}

// Lives for one connection. Resizing changes the system tab presentation,
// never the identity of a page, its stack, or an editor presented from it.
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

    mutating func open(_ url: URL, grouped: Bool = false) {
        guard url.scheme == "jiran", let host = url.host else { return }
        switch host {
        case "accounts", "quota", "fingerprints":
            page = .accounts
            health = host == "quota"
            paths[page] = NavigationPath()
            if host == "fingerprints" { paths[page]?.append(Route.fingerprints) }
            return
        case "widgets": page = grouped ? .widgets : .more
        case "trend", "models":
            page = .analysis
            analysis = host == "models" ? "Models" : "Trend"
            search = ""
        case "today", "dashboard": page = .overview
        default: return
        }
        paths[page] = NavigationPath()
        if host == "widgets" && !grouped { paths[page]?.append(Page.widgets) }
    }
}

struct MainNavigation: View {
    @Environment(Workspace.self) private var app
    @Environment(\.dynamicTypeSize) private var type
    @State private var navigation = NavigationState()
    @AppStorage("navigationAccent") private var accent = "jiran"
    @AppStorage("haptics") private var haptics = "standard"

    private var grouped: Bool {
        if #available(iOS 18, *) { return UIDevice.current.userInterfaceIdiom == .pad }
        return false
    }

    var body: some View {
        tabs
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
            .onOpenURL { navigation.open($0, grouped: grouped) }
            .sensoryFeedback(trigger:navigation.page) { _,_ in
                haptics == "off" ? nil : haptics == "enhanced" ? .impact(weight:.medium) : .selection
            }
    }

    @ViewBuilder private var tabs: some View {
        if #available(iOS 18, *) {
            TabView(selection: $navigation.page) {
                ForEach(grouped ? Page.primary : Page.phoneTabs) { page in
                    Tab(value: page) { stack(page) } label: { page.label(for: type) }
                        .badge(page == .accounts ? app.quotaReviewCount : 0)
                        .accessibilityIdentifier((grouped ? "sidebar." : "tab.") + page.rawValue)
                }
                if grouped {
                    ForEach(PageGroup.allCases) { group in
                        TabSection {
                            ForEach(group.pages) { page in
                                Tab(value: page) { stack(page) } label: { page.label(for: type) }
                                    .accessibilityIdentifier("sidebar." + page.rawValue)
                            }
                        } header: {
                            Text(tr(group.rawValue))
                        }
                    }
                }
            }
            .tabViewStyle(.sidebarAdaptable)
            .tint(JiranAccent.resolve(accent))
        } else {
            TabView(selection: $navigation.page) {
                ForEach(Page.phoneTabs) { page in
                    stack(page).tabItem { page.label(for: type) }.tag(page)
                        .badge(page == .accounts ? app.quotaReviewCount : 0)
                        .accessibilityIdentifier("tab." + page.rawValue)
                }
            }
        }
    }

    private func stack(_ page: Page) -> some View {
        NavigationStack(path: $navigation[page]) {
            root(page)
                .navigationTitle(tr(page.rawValue))
                .toolbar {
                    if page == .overview || page == .analysis || page == .devices {
                        ToolbarItem(placement: .primaryAction) {
                            PageShortcut(page: .settings) { Label(tr("Settings"), systemImage: "gearshape") }
                                .tint(.primary)
                                .accessibilityIdentifier("workspace.settings")
                        }
                    }
                }
                .navigationDestination(for: Page.self, destination: root)
                .navigationDestination(for: Route.self, destination: destination)
                .navigationDestination(for: SessionLink.self) { SessionDetail(row: $0.row) }
        }
        .environment(\.hasGroupedTabs, grouped)
        .environment(\.quotaHealth, $navigation.health)
            .environment(\.pageSelection, $navigation.page)
        .tint(JiranAccent.resolve(accent))
    }

    @ViewBuilder private func root(_ page: Page) -> some View {
        switch page {
        case .overview: Overview()
        case .analysis: Analysis(tab: $navigation.analysis, search: $navigation.search)
        case .devices: Devices()
        case .more: More()
        case .limits:
            if app.stats.quotas(at: app.now).contains(where: \.reported) { ReportedLimits() }
            else { Limits() }
        case .sessions: Sessions()
        case .projects: Projects()
        case .accounts: Accounts(health: $navigation.health, editor: $navigation.accountEditor)
        case .pricing: Pricing()
        case .fingerprints: FingerprintManager()
        case .widgets: WidgetPreferences()
        case .settings: Settings()
        }
    }

    @ViewBuilder private func destination(_ route: Route) -> some View {
        switch route {
        case .device(let id): DeviceDetail(id: id)
        case .breakdown(let id, let model): Breakdown(id: id, model: model)
        case .comparison: ModelComparison()
        case .fingerprints: FingerprintManager()
        case .history(let showCost):
            Surface(wide: true) { History(showCost: showCost, useHistoryDevice: false) }.navigationTitle(tr("Trend"))
        case .sessions(let model, let client, let project): Sessions(model: model, client: client, project: project)
        }
    }
}
