import SwiftUI
import BackgroundTasks

enum Page: String, CaseIterable, Identifiable, Hashable {
    case overview, analysis, devices, more
    var id: String { rawValue }
    var symbol: String {
        switch self {
        case .overview: "house"
        case .analysis: "chart.bar"
        case .devices: "desktopcomputer"
        case .more: "square.grid.2x2"
        }
    }
    var label: some View { Label(tr(rawValue),systemImage:symbol) }
}

@main
struct JiranApp: App {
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
    @Environment(\.horizontalSizeClass) var size
    @Environment(\.colorScheme) var scheme
    @Environment(\.accessibilityReduceMotion) var reduce
    @AppStorage("accent") var accent = "system"
    @AppStorage("currency") var currency = "USD"
    @AppStorage("motion") var motion = "system"
    @AppStorage("haptics") var haptics = "standard"
    var body: some View {
        navigationContent()
        .id(app.generation)
        .safeAreaInset(edge:.top) {
            if !app.banner.isEmpty {
                HStack {
                    Label(app.banner,systemImage:"exclamationmark.triangle")
                    Spacer()
                    Button(tr("Retry")) { app.retry += 1; Task { await app.refresh() } }
                }.font(.footnote).padding(10).background(.background)
            }
        }
        .environment(\.money,app.money(currency))
        .tint(Classic.color(accent,dark:scheme == .dark))
        .transaction { if reduce || motion == "reduced" { $0.disablesAnimations = true } }
        .sensoryFeedback(trigger:app.page) { _,_ in
            haptics == "off" ? nil : haptics == "enhanced" ? .impact(weight:.medium) : .selection
        }
        .task(id:app.generation.uuidString+String(phase == .active)) {
            guard phase == .active else { return }
            await app.stream()
        }
        .task(id:app.generation.uuidString+currency+String(phase == .active)) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                app.now = .now
                await app.refreshRates()
                try? await Task.sleep(for:.seconds(30))
            }
        }
        .task(id:app.rangeKey+app.generation.uuidString) { await app.loadRange() }
        .task(id:app.detailKey+String(app.retry)+app.generation.uuidString) { await app.loadDetail() }
        .onOpenURL(perform: openWidget)
    }

    private func openWidget(_ url: URL) {
        guard url.scheme == "jiran", let host = url.host, app.hub != nil else { return }
        switch host {
        case "quota": app.page = .more
        case "trend", "models": app.page = .analysis
        case "today", "dashboard": app.page = .overview
        default: return
        }
        app.destination = host
    }

    private var sidebarSelection: Binding<Page?> {
        Binding(get: { app.page }, set: { if let page = $0 { app.page = page } })
    }

    @ViewBuilder
    func navigationContent() -> some View {
        @Bindable var model = app
        if app.hub == nil {
            NavigationStack { Settings() }
        } else if size == .regular {
            NavigationSplitView {
                List(Page.allCases, selection: sidebarSelection) { page in
                    NavigationLink(value: page) { page.label }
                }
                    .navigationTitle(tr("brand.name"))
            } detail: { stack(app.page).id(app.page) }
        } else {
            TabView(selection:$model.page) {
                ForEach(Page.allCases) { p in stack(p).tabItem { p.label }.tag(p) }
            }
        }
    }
    func stack(_ p: Page) -> some View {
        NavigationStack {
            Group {
                switch p {
                case .overview: Overview()
                case .analysis: Analysis()
                case .devices: Devices()
                case .more: More()
                }
            }
            .navigationTitle(tr(p.rawValue))
            .toolbar { ToolbarItem { NavigationLink { Settings() } label: { Label(tr("Settings"),systemImage:"gearshape") } } }
        }
    }
}

extension EnvironmentValues {
    @Entry var money = Money()
}

struct Surface<Content: View>: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(Workspace.self) private var app
    @ViewBuilder var content: () -> Content
    var body: some View {
        ScrollView {
            LazyVStack(alignment:.leading,spacing:16,content:content)
                .frame(maxWidth:820).padding(16).frame(maxWidth:.infinity)
        }
        .background(Color(rgb:scheme == .dark ? 0x141414 : 0xF5F5F5))
        .refreshable { app.retry += 1; await app.refresh() }
    }
}
struct Card<Content: View>: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.colorSchemeContrast) private var contrast
    let title: String
    let content: () -> Content
    init(_ title: String = "", @ViewBuilder content:@escaping () -> Content) {
        self.title = title
        self.content = content
    }
    var body: some View {
        VStack(alignment:.leading,spacing:12) {
            if !title.isEmpty { Text(title).font(.headline) }
            content()
        }
        .frame(maxWidth:.infinity,alignment:.leading).padding(16)
        .background(Color(rgb:scheme == .dark ? 0x242424 : 0xFFFFFF),in:RoundedRectangle(cornerRadius:8))
        .overlay(RoundedRectangle(cornerRadius:8).stroke(.primary.opacity(contrast == .increased ? 0.6 : 0.09)))
        .shadow(color:.black.opacity(0.04),radius:2,y:1)
    }
}
struct Tool: View {
    let id: String
    init(_ id: String) { self.id = id }
    static let branding: [String:[String:String]] = {
        guard let url = Bundle.main.url(forResource:"Branding",withExtension:"json"),
              let data = try? Data(contentsOf:url) else { return [:] }
        return (try? JSONDecoder().decode([String:[String:String]].self,from:data)) ?? [:]
    }()
    static func name(_ id: String) -> String { branding[id]?["label"] ?? id }
    var body: some View {
        HStack {
            if Self.branding[id] != nil {
                Image("client-"+id).resizable().scaledToFit().frame(width:22,height:22).accessibilityHidden(true)
            }
            Text(Self.name(id))
        }
    }
}
struct LoadError: View {
    let message: String
    let retry: () -> Void
    var body: some View {
        if message.isEmpty { ProgressView().frame(maxWidth:.infinity) }
        else { VStack { Text(message); Button(tr("Retry"),action:retry) } }
    }
}
