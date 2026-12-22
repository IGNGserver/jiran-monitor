import SwiftUI

// Only controls opt into glass. Leave bars, sheets, scroll edges and their
// accessibility adaptations to SwiftUI.
extension View {
    func readingScope() -> some View { modifier(ReadingScope()) }

    @ViewBuilder func primaryAction() -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26, *) {
            buttonStyle(.glassProminent)
        } else {
            buttonStyle(.borderedProminent)
        }
        #else
        buttonStyle(.borderedProminent)
        #endif
    }

    @ViewBuilder func filterActions() -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26, *) {
            // Menus derive their label color from tint. Keep their text
            // legible over glass even when the chart accent is a light color.
            GlassEffectContainer { self.buttonStyle(.glass).tint(.primary) }
        } else {
            buttonStyle(.bordered)
        }
        #else
        buttonStyle(.bordered)
        #endif
    }

    @ViewBuilder func deviceFieldStyle() -> some View {
        #if compiler(>=6.4)
        if #available(iOS 27, *) {
            textFieldStyle(.bordered)
        } else {
            textFieldStyle(.roundedBorder)
        }
        #else
        textFieldStyle(.roundedBorder)
        #endif
    }

    // Keep search discoverable above phone content without adding another
    // persistent row. The iPad toolbar adapts its own field as the window resizes.
    @ViewBuilder func readingSearch(text: Binding<String>, prompt: String) -> some View {
        let searchableContent = searchable(text: text, prompt: Text(prompt))
        #if compiler(>=6.2)
        if #available(iOS 26, *), UIDevice.current.userInterfaceIdiom == .phone {
            searchableContent
                .toolbar { DefaultToolbarItem(kind: .search, placement: .topBarTrailing) }
                .searchToolbarBehavior(.minimize)
        } else {
            searchableContent
        }
        #else
        searchableContent
        #endif
    }

    // Only navigation uses the tabs role. SwiftUI draws the track and
    // selection together, including pressed, dragged and resting states.
    @ViewBuilder func sectionPicker() -> some View {
        #if compiler(>=6.4)
        if #available(iOS 27, *) {
            pickerStyle(.tabs)
        } else {
            pickerStyle(.segmented)
        }
        #else
        pickerStyle(.segmented)
        #endif
    }
}

// Standalone period and quota filters share one readable width on iPad.
private struct ReadingScope: ViewModifier {
    @Environment(\.horizontalSizeClass) private var sizeClass
    @ScaledMetric(relativeTo: .body) private var width: CGFloat = 440

    func body(content: Content) -> some View {
        content.frame(maxWidth: sizeClass == .regular ? width : .infinity, alignment: .leading)
    }
}

// Some SF Symbols have a short bounding box. Give the native menu label
// a minimum line height even when SwiftUI displays only its icon.
struct FilterLabel: View {
    @ScaledMetric(relativeTo: .body) private var symbolHeight: CGFloat = 14
    let title: String
    let systemImage: String

    init(_ title: String, systemImage: String) {
        self.title = title
        self.systemImage = systemImage
    }

    var body: some View {
        let side = max(21, symbolHeight)
        Label(title, systemImage: systemImage)
            .frame(minWidth: side, minHeight: side)
    }
}

// Measure the detail pane, excluding the sidebar. The toolbar keeps its
// picker mounted when lazy rows scroll away.
private struct ReportToolbarSpace: ViewModifier {
    @Binding var fits: Bool
    let pickerWidth: CGFloat
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.dynamicTypeSize) private var type

    func body(content: Content) -> some View {
        // Reserve space for the sidebar button, search and trailing actions.
        let minimumWidth = pickerWidth + 320
        let eligible = sizeClass == .regular && type < .xxLarge
        content.onGeometryChange(for: Bool.self) { proxy in
            guard #available(iOS 26, *) else { return false }
            return eligible && proxy.size.width >= minimumWidth
        } action: { fits = $0 }
    }
}

extension View {
    func reportToolbarSpace(_ fits: Binding<Bool>, pickerWidth: CGFloat) -> some View {
        modifier(ReportToolbarSpace(fits: fits, pickerWidth: pickerWidth))
    }
}

extension ToolbarContent {
    // A segmented picker draws its own glass. Leading and trailing toolbar
    // groups otherwise add a second outline around the ends of the track.
    @ToolbarContentBuilder
    func usePickerBackground() -> some ToolbarContent {
        #if compiler(>=6.2)
        if #available(iOS 26, *) {
            sharedBackgroundVisibility(.hidden)
        } else {
            self
        }
        #else
        self
        #endif
    }
}

extension EnvironmentValues {
    @Entry var inReportToolbar = false
}

#if compiler(>=6.2)
// A plain inline Picker uses a white selection on a gray track. Give it the
// same native toolbar context as the report filters, without a second backdrop.
@available(iOS 26, *)
private struct InlinePickerBar<Content: View>: UIViewRepresentable {
    let content: Content

    private func configuration(_ context: Context) -> some UIContentConfiguration {
        UIHostingConfiguration {
            content.disabled(!context.environment.isEnabled)
        }
        .margins(.all, 0)
    }

    func makeUIView(context: Context) -> UIToolbar {
        let bar = UIToolbar()
        let item = UIBarButtonItem(customView: configuration(context).makeContentView())
        item.hidesSharedBackground = true
        bar.items = [item]
        return bar
    }

    func updateUIView(_ bar: UIToolbar, context: Context) {
        // Preserve the bar item and picker across live updates and resizing.
        let host = bar.items?.first?.customView as? UIContentView
        host?.configuration = configuration(context)
    }
}
#endif

struct ChoicePicker<Selection: Hashable, Content: View>: View {
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.inReportToolbar) private var inToolbar
    let title: String
    @Binding var selection: Selection
    var navigation = false
    var showsMenuTitle = true
    @ViewBuilder var content: () -> Content

    var body: some View {
        let picker = Picker(title, selection: $selection, content: content)
        if type >= .accessibility3 {
            VStack(alignment: .leading, spacing: 6) {
                if !navigation && showsMenuTitle {
                    Text(title).font(.subheadline).foregroundStyle(.readingDetail).accessibilityHidden(true)
                }
                picker.pickerStyle(.menu).labelsHidden().accessibilityLabel(title)
                    .fixedSize(horizontal: false, vertical: true)
            }
        } else if type >= .xxLarge && !showsMenuTitle {
            picker.pickerStyle(.menu).labelsHidden().accessibilityLabel(title)
        } else if type >= .xxLarge {
            LabeledContent(title) { picker.labelsHidden().pickerStyle(.menu) }
        } else {
            let segments = Group {
                if navigation { picker.sectionPicker() }
                else { picker.pickerStyle(.segmented) }
            }
            #if compiler(>=6.2)
            if #available(iOS 26, *), !inToolbar {
                GeometryReader { proxy in
                    InlinePickerBar(content: segments.frame(width: proxy.size.width))
                }
                .frame(height: 52)
            } else {
                segments
            }
            #else
            segments
            #endif
        }
    }
}

// Keep the same Picker and Menu instances through window resizes. On iPad
// an entire row of long segments leaves little useful room for other filters.
struct ScopeBar<Scope: View, Filters: View>: View {
    @Environment(\.dynamicTypeSize) private var type
    @ScaledMetric(relativeTo: .body) private var preferred: CGFloat = 374
    @State private var wide = false
    @ViewBuilder var scope: () -> Scope
    @ViewBuilder var filters: () -> Filters

    var body: some View {
        let width = max(340, preferred)
        let threshold = type >= .xxLarge ? CGFloat.infinity : width + 374
        let layout = wide ? AnyLayout(HStackLayout(spacing: 20))
                          : AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
        layout {
            VStack(alignment: .leading, content: scope)
                .frame(width: wide ? width : nil, alignment: .leading)
            VStack(alignment: .leading, spacing: 8, content: filters)
                .frame(maxWidth: .infinity, alignment: wide ? .trailing : .leading)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: Bool.self) { $0.size.width >= threshold } action: { wide = $0 }
    }
}

// Keep reading surfaces opaque. ConcentricRectangle takes the system's
// container corners into account without drawing a second glass layer.
extension View {
    @ViewBuilder func readingSurface() -> some View {
        let base = backgroundStyle(Color(uiColor: .secondarySystemGroupedBackground))
        #if compiler(>=6.2)
        if #available(iOS 26, *) {
            base.clipShape(.rect(corners: .concentric(minimum: .fixed(26)), isUniform: true))
        } else {
            base
        }
        #else
        base
        #endif
    }
}

enum ReportAnchor { case top }

// Use the same scope and selection in both placements. Only page-level
// choices belong in the toolbar. Chart metrics stay with their own chart.
struct FilteredReport<Scope: View, Content: View>: View {
    var showsScope = true
    @ViewBuilder var scope: () -> Scope
    @ViewBuilder var content: () -> Content
    @ScaledMetric(relativeTo: .body) private var width: CGFloat = 400
    @State private var fits = false

    var body: some View {
        Surface(wide: true) {
            if showsScope && !fits { scope().readingScope() }
            content()
        }
        .reportToolbarSpace($fits, pickerWidth: width)
        .toolbar {
            if showsScope && fits {
                ToolbarItem(placement: .topBarLeading) {
                    scope().environment(\.inReportToolbar, true).frame(width: width)
                }
                    .usePickerBackground()
            }
        }
    }
}

struct Surface<Content: View>: View {
    @Environment(Workspace.self) private var app
    var wide = false
    @ViewBuilder var content: () -> Content

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18, content: content)
                .frame(maxWidth: wide ? .infinity : 720, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.top, 10)
                .padding(.bottom, 20)
                .frame(maxWidth: .infinity)
                .id(ReportAnchor.top)
        }
        .background(JiranPalette.canvas)
        .scrollDismissesKeyboard(.interactively)
        .refreshable { app.retry += 1; await app.refresh() }
    }
}

// Avoid a vacant column when there are fewer readings than can fit.
// Balance the rows without changing the order of the supplied views.
func readingColumns(width: CGFloat, minimum: CGFloat, count: Int?, spacing: CGFloat) -> Int {
    let capacity = max(1, Int((width + spacing) / (minimum + spacing)))
    guard let count, count > 0 else { return capacity }
    let rows = (count - 1) / capacity + 1
    return (count - 1) / rows + 1
}

struct ReadingGrid<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var type
    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1
    @State private var columnCount: Int?
    var itemCount: Int? = nil
    var minimum: CGFloat = 340
    var spacing: CGFloat = 16
    @ViewBuilder var content: () -> Content

    var body: some View {
        let column = GridItem(.flexible(), spacing: spacing, alignment: .top)
        let width = minimum * max(1, scale)
        let adaptive = GridItem(.adaptive(minimum: width), spacing: spacing, alignment: .top)
        if type.isAccessibilitySize || itemCount == 1 {
            LazyVGrid(columns: [column], alignment: .leading, spacing: spacing, content: content)
        } else if let count = itemCount {
            let gap = spacing
            let columns = columnCount.map { Array(repeating: column, count: $0) } ?? [adaptive]
            LazyVGrid(columns: columns, alignment: .leading, spacing: gap, content: content)
                .onGeometryChange(for: Int.self) { proxy in
                    readingColumns(width: proxy.size.width, minimum: width, count: count, spacing: gap)
                } action: { columnCount = $0 }
        } else {
            LazyVGrid(columns: [adaptive], alignment: .leading, spacing: spacing, content: content)
        }
    }
}

struct SectionTitle: View {
    let title: String
    let symbol: String?

    var body: some View {
        HStack(spacing: 8) {
            if let symbol {
                Image(systemName: symbol).symbolRenderingMode(.hierarchical).foregroundStyle(.secondary).accessibilityHidden(true)
            }
            Text(title)
        }
        .font(.headline).accessibilityAddTraits(.isHeader)
    }
}

struct Card<Content: View>: View {
    @Environment(\.horizontalSizeClass) private var sizeClass
    let title: String
    let symbol: String?
    let content: () -> Content
    init(_ title: String = "", symbol: String? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.symbol = symbol
        self.content = content
    }

    var body: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 16) {
                if !title.isEmpty { SectionTitle(title: title, symbol: symbol) }
                content()
            }
            .padding(sizeClass == .regular ? 6 : 2)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .readingSurface()
    }
}

struct ReadingTimestamp: View {
    let label: String
    let value: String
    var compact = false

    var body: some View {
        if !value.isEmpty {
            let date = DisplayTime.parse(value)
            let full = date?.formatted(date: .abbreviated, time: .shortened) ?? value
            let short = date.map { DisplayTime.quotaTime($0) } ?? full
            ViewThatFits(in: .horizontal) {
                if !compact && full != short { line(full) }
                line(short)
                VStack(alignment: .leading, spacing: 2) {
                    Text(tr(label))
                    Text(short)
                }
            }
            .foregroundStyle(.readingDetail)
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isStaticText)
            .accessibilityLabel(tr(label))
            .accessibilityValue(full)
        }
    }

    private func line(_ text: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(tr(label)).fixedSize()
            if !compact { Spacer(minLength: 8) }
            Text(text).fixedSize()
        }
    }
}

struct AdaptiveRow<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(content: content).fixedSize(horizontal: true, vertical: false)
            VStack(alignment: .leading, content: content)
        }
    }
}

struct EmptyState: View {
    var symbol = "chart.bar"
    var message = "No data"
    var body: some View {
        ContentUnavailableView(tr(message), systemImage: symbol)
    }
}

struct EmptyAccountFilter: View {
    enum Reason {
        case search, attention, disabled, low, syncIssues

        var label: (title: String, symbol: String) {
            switch self {
            case .search: ("No matches", "magnifyingglass")
            case .attention: ("No accounts need attention", "checkmark.circle")
            case .syncIssues: ("No quota sync issues", "checkmark.circle")
            case .disabled: ("No disabled accounts", "person.crop.circle.badge.minus")
            case .low: ("No low quotas", "gauge.with.dots.needle.67percent")
            }
        }
    }

    let reason: Reason
    let reset: () -> Void
    @Environment(\.dismissSearch) private var dismissSearch

    var body: some View {
        ContentUnavailableView {
            Label(tr(reason.label.title), systemImage: reason.label.symbol)
        } actions: {
            Button(tr(reason == .search ? "Clear filters" : "View all")) {
                if reason == .search { dismissSearch() }
                reset()
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
            .tint(.primary)
            .accessibilityIdentifier("accountFilters.reset")
        }
    }
}

struct LoadError: View {
    let message: String
    let retry: () -> Void
    var body: some View {
        if message.isEmpty {
            ProgressView(tr("Loading")).frame(maxWidth: .infinity).padding()
        } else {
            ContentUnavailableView {
                Label(tr("Unable to load"), systemImage: "exclamationmark.triangle")
            } description: {
                Text(message)
            } actions: {
                Button(tr("Retry"), action: retry).buttonStyle(.bordered)
            }
        }
    }
}

struct ConnectionNotice: View {
    @Environment(Workspace.self) private var app

    var body: some View {
        if !app.banner.isEmpty {
            HStack {
                Label(app.banner, systemImage: "exclamationmark.triangle")
                Spacer()
                Button(tr("Retry")) {
                    app.retry += 1
                    Task { await app.refresh() }
                }.buttonStyle(.bordered)
            }
            .font(.subheadline)
            .padding(.horizontal)
            .padding(.vertical, 6)
            .background(.background)
        }
    }
}

struct EditorForm<Content: View>: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    let busy: Bool
    let error: String
    var canSave = true
    let save: () async -> Void
    @ViewBuilder var content: () -> Content

    var body: some View {
        NavigationStack {
            Form(content: content)
                .formStyle(.grouped)
                .scrollDismissesKeyboard(.interactively)
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    if !error.isEmpty {
                        Label(error, systemImage: "exclamationmark.triangle")
                            .font(.subheadline)
                            .padding().frame(maxWidth: .infinity)
                            .background(.background)
                    }
                }
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(tr("Cancel")) { dismiss() }.accessibilityIdentifier("editor.cancel")
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        if busy { ProgressView(tr("Loading")) }
                        else {
                            Button(tr("Save")) { Task { await save() } }
                                .disabled(!canSave)
                                .accessibilityIdentifier("editor.save")
                        }
                    }
                }
        }
        .disabled(busy)
        .interactiveDismissDisabled(busy)
    }
}

// Use the width left by the system sidebar, including in a resized iPad window.
// AnyLayout keeps control identity and drafts when the columns reflow.
struct ReadingPair<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var type
    @ScaledMetric(relativeTo: .body) private var minimum: CGFloat = 344
    @State private var wide = false
    private let content: (Bool) -> Content

    init(@ViewBuilder content: @escaping () -> Content) {
        self.content = { _ in content() }
    }

    init(@ViewBuilder content: @escaping (Bool) -> Content) {
        self.content = content
    }

    var body: some View {
        let threshold = type.isAccessibilitySize ? CGFloat.infinity : 2 * max(344, minimum) + 16
        let layout = wide ? AnyLayout(HStackLayout(alignment: .top, spacing: 16))
                          : AnyLayout(VStackLayout(alignment: .leading, spacing: 16))
        layout { content(wide) }
            .frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: Bool.self) { $0.size.width >= threshold } action: { wide = $0 }
    }
}
