import SwiftUI

// Only controls opt into glass. Leave bars, sheets, scroll edges and their
// accessibility adaptations to SwiftUI.
extension View {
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
            GlassEffectContainer { self.buttonStyle(.glass) }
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

struct ChoicePicker<Selection: Hashable, Content: View>: View {
    @Environment(\.dynamicTypeSize) private var type
    let title: String
    @Binding var selection: Selection
    var navigation = false
    @ViewBuilder var content: () -> Content

    var body: some View {
        let picker = Picker(title, selection: $selection, content: content)
        if type >= .accessibility3 {
            VStack(alignment: .leading, spacing: 6) {
                if !navigation {
                    Text(title).font(.subheadline).foregroundStyle(.secondary).accessibilityHidden(true)
                }
                picker.pickerStyle(.menu).labelsHidden().accessibilityLabel(title)
                    .fixedSize(horizontal: false, vertical: true)
            }
        } else if type >= .xxLarge {
            LabeledContent(title) { picker.labelsHidden().pickerStyle(.menu) }
        } else if navigation {
            picker.sectionPicker()
        } else {
            picker.pickerStyle(.segmented)
        }
    }
}

struct Surface<Content: View>: View {
    @Environment(Workspace.self) private var app
    var wide = false
    @ViewBuilder var content: () -> Content

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 20, content: content)
                .frame(maxWidth: wide ? 1160 : 720)
                .padding()
                .frame(maxWidth: .infinity)
        }
        .background(Color(uiColor: .systemGroupedBackground))
        .scrollDismissesKeyboard(.interactively)
        .refreshable { app.retry += 1; await app.refresh() }
    }
}

struct MetricHeadline: View {
    @Environment(\.dynamicTypeSize) private var type
    let label: String
    let value: String
    var cost = false
    var body: some View {
        if !type.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 4) {
                Text(value).font(.title.bold().monospacedDigit()).fontDesign(.rounded)
                Label(tr(cost ? "Highest cost" : "Highest usage") + " · " + label, systemImage: "chart.bar.xaxis")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
            .accessibilityElement(children: .combine)
        }
    }
}

struct ReadingGrid<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var type
    @ScaledMetric(relativeTo: .body) private var minimum: CGFloat = 340
    @State private var fitsPair = false
    var itemCount: Int? = nil
    @ViewBuilder var content: () -> Content

    // Keep small account collections balanced when an iPad could fit three across.
    private var columns: [GridItem] {
        let flexible = GridItem(.flexible(), spacing: 16, alignment: .top)
        if type.isAccessibilitySize || itemCount == 1 { return [flexible] }
        if itemCount == 2 || itemCount == 4 {
            return fitsPair ? [flexible, flexible] : [flexible]
        }
        return [GridItem(.adaptive(minimum: max(340, minimum)), spacing: 16, alignment: .top)]
    }

    var body: some View {
        let threshold = 2 * max(340, minimum) + 16
        LazyVGrid(columns: columns, alignment: .leading, spacing: 16, content: content)
            .onGeometryChange(for: Bool.self) { $0.size.width >= threshold } action: { fitsPair = $0 }
    }
}

struct SectionTitle: View {
    let title: String
    let symbol: String?

    var body: some View {
        HStack(spacing: 8) {
            if let symbol {
                Image(systemName: symbol).foregroundStyle(.tint).accessibilityHidden(true)
            }
            Text(title)
        }
        .font(.title3.bold()).accessibilityAddTraits(.isHeader)
    }
}

struct Card<Content: View>: View {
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
            VStack(alignment: .leading, spacing: 16, content: content)
                .frame(maxWidth: .infinity, alignment: .leading)
        } label: {
            if !title.isEmpty {
                SectionTitle(title: title, symbol: symbol)
            }
        }
        .backgroundStyle(Color(uiColor: .secondarySystemGroupedBackground))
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
                        else { Button(tr("Save")) { Task { await save() } }.disabled(!canSave) }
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
    @ViewBuilder var content: () -> Content

    var body: some View {
        let threshold = type.isAccessibilitySize ? CGFloat.infinity : 2 * max(344, minimum) + 16
        let layout = wide ? AnyLayout(HStackLayout(alignment: .top, spacing: 16))
                          : AnyLayout(VStackLayout(alignment: .leading, spacing: 16))
        layout { content() }
            .frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: Bool.self) { $0.size.width >= threshold } action: { wide = $0 }
    }
}
