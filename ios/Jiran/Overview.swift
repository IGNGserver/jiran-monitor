import SwiftUI
import Charts

struct PeriodControls<Extra: View>: View {
    var periodInToolbar = false
    @ViewBuilder var extra: () -> Extra
    @Environment(\.dynamicTypeSize) private var type
    @Environment(Workspace.self) var app
    @State var picking = false

    // Measure the complete row. Preserve the period title longest, and
    // keep the selected device name while the other labels still fit.
    private enum Layout { case standard, deviceSymbol, periodTitle }

    private func filters(_ layout: Layout = .standard) -> some View {
        HStack(spacing: 8) {
            if layout == .periodTitle { scope.labelStyle(.titleOnly) } else { scope }
            if layout == .deviceSymbol { device.labelStyle(.iconOnly) } else { device }
            extra()
        }
        .controlSize(type >= .accessibility3 ? .regular : .large)
        .filterActions()
        .fixedSize(horizontal: true, vertical: false)
    }

    private var symbols: some View {
        filters().labelStyle(.iconOnly).imageScale(.small).buttonBorderShape(.circle)
    }

    var body: some View {
        Group {
            if periodInToolbar {
                device.filterActions()
            } else {
                compactFilters
            }
        }
        .sheet(isPresented: $picking) { PeriodEditor(start: app.start, end: app.end) }
        if (app.period == .null && app.banner.isEmpty) || (app.scope.range && !app.rangeError.isEmpty) {
            LoadError(message: app.scope.range ? app.rangeError : "") { app.retry += 1 }
        }
        if app.scope.range && app.period["coverage"]["head"].text == "missing" {
            Label(tr("Partial data"),systemImage:"exclamationmark.triangle")
                .font(.footnote).foregroundStyle(JiranPalette.warningText)
        }
    }

    private var compactFilters: some View {
        ViewThatFits(in: .horizontal) {
            filters().labelStyle(.titleAndIcon)
            filters().labelStyle(.titleOnly)
            if app.filter.isEmpty { filters(.deviceSymbol).labelStyle(.titleOnly) }
            filters(.periodTitle).labelStyle(.iconOnly)
            symbols
            ScrollView(.horizontal) { symbols }.scrollClipDisabled()
        }
    }

    private var periodTitle: String {
        app.scope == .custom ? app.clock.day(app.start) + " – " + app.clock.day(app.end) : tr(app.scope.rawValue)
    }

    private func select(_ period: Scope) {
        if period == .custom {
            picking = true
        } else {
            app.selectPreset(period)
        }
    }

    private var scope: some View {
        Menu {
            ForEach(Scope.allCases,id:\.self) { s in
                Button(tr(s.rawValue)) { select(s) }
            }
        } label: {
            FilterLabel(periodTitle, systemImage: "calendar")
        }
        .accessibilityLabel(tr("Period"))
        .accessibilityValue(periodTitle)
        .accessibilityIdentifier("period.scope")
    }
    private var device: some View {
        @Bindable var vm = app
        let title = app.filter.isEmpty ? tr("All devices") : app.device.name
        return Menu {
            Picker(tr("devices"),selection:$vm.filter) {
                Text(tr("All devices")).tag("")
                ForEach(app.stats.devices,id:\.deviceID) { d in Text(d.name).tag(d.deviceID) }
            }
        } label: {
            FilterLabel(title, systemImage: "desktopcomputer")
        }
        .disabled(app.scope.range)
        .accessibilityLabel(tr("devices"))
        .accessibilityValue(title)
        .accessibilityIdentifier("period.device")
    }
}

extension PeriodControls where Extra == EmptyView {
    init(periodInToolbar: Bool = false) { self.init(periodInToolbar: periodInToolbar) { EmptyView() } }
}

private extension Workspace {
    func selectPreset(_ period: Scope) {
        scope = period
        if period.range { filter = "" }
    }
}

private struct PeriodEditor: View {
    @Environment(Workspace.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State var start: Date
    @State var end: Date

    var body: some View {
        NavigationStack {
            Form {
                DatePicker(tr("From"),selection:$start,displayedComponents:.date)
                DatePicker(tr("To"),selection:$end,displayedComponents:.date)
                Text(tr("Whole calendar days")).font(.footnote)
            }
            .environment(\.timeZone,app.clock.calendar.timeZone)
            .navigationTitle(tr("custom"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(tr("Cancel")) { dismiss() }
                        .accessibilityIdentifier("period.cancel")
                }
                ToolbarItem(placement:.confirmationAction) {
                    Button(tr("Apply")) {
                        app.start = start
                        app.end = end
                        app.scope = .custom
                        app.filter = ""
                        dismiss()
                    }.disabled(app.clock.day(start) > app.clock.day(end))
                }
            }
        }.presentationDetents([.medium,.large])
    }
}

struct Overview: View {
    @State private var fitsPresets = false
    @State private var editingPeriod = false
    @ScaledMetric(relativeTo: .body) private var presetWidth: CGFloat = 408

    @Environment(Workspace.self) private var app
    @Environment(\.money) private var money
    @AppStorage("limitCount") private var limitCount = 3
    @State private var refreshing = false
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        let showPresets = fitsPresets && app.scope != .custom
        let days = app.stats.chartDays(app.stats["historyPreview"]["daily"].rows, now: app.now, received: app.updated)
        let quotas = app.stats.quotaAccounts.prefix(max(0, limitCount))
        Surface(wide: true) {
            PeriodControls(periodInToolbar: showPresets)
            if app.stats.validStats {
                Card {
                    SummaryLayout {
                        summary
                        if app.filter.isEmpty && !days.isEmpty {
                            TrendPlot(days: days, compact: true)
                        }
                    }
                }
                if !quotas.isEmpty {
                    Card {
                        let heading = type.isAccessibilitySize
                            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                            : AnyLayout(HStackLayout())
                        heading {
                            SectionTitle(title: tr("Quota"), symbol: nil)
                            if !type.isAccessibilitySize { Spacer() }
                            PageShortcut(page: .limits) {
                                HStack(spacing: 4) {
                                    Text(tr("View all"))
                                    Image(systemName: "chevron.forward").font(.caption.bold())
                                }
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                            }
                            .font(.subheadline.weight(.medium))
                            .accessibilityIdentifier("overview.quota")
                        }
                        ReadingGrid(itemCount: quotas.count, minimum: 244, spacing: 20) {
                            ForEach(quotas) { account in
                                let reading = QuotaReading(account.provider, now: app.now)
                                if reading.reported {
                                    ReportedQuotaRow(reading: reading, peers: quotas.map(\.provider), compact: true)
                                } else {
                                    QuotaRow(provider: account.provider, compact: true, duplicateNumber: account.duplicateNumber)
                                }
                            }
                        }
                    }
                }
                if app.period["totalTokens"].count == 0 && app.period["clients"].dict.isEmpty && app.period["models"].dict.isEmpty {
                    EmptyState(message: "No usage")
                } else {
                    ReadingPair {
                        Ranking(models: false, limit: 5)
                        Ranking(models: true, limit: 5)
                    }
                }
            }
        }
        .reportToolbarSpace($fitsPresets, pickerWidth: presetWidth)
        .sheet(isPresented: $editingPeriod) { PeriodEditor(start: app.start, end: app.end) }
        .toolbar {
            if showPresets {
                ToolbarItem(placement: .topBarTrailing) {
                    Picker(tr("Period"), selection: Binding(get: { app.scope }, set: { period in app.selectPreset(period) })) {
                        ForEach(Scope.presets, id: \.self) { period in
                            Text(tr(period.rawValue)).tag(period)
                        }
                    }
                    .pickerStyle(.segmented)
                    .frame(width: presetWidth)
                    .accessibilityIdentifier("period.scope")
                }
                .usePickerBackground()
                #if compiler(>=6.2)
                if #available(iOS 26, *) { ToolbarSpacer(.fixed, placement: .topBarTrailing) }
                #endif
                ToolbarItem(placement: .topBarTrailing) {
                    Button(tr("custom"), systemImage: "calendar") { editingPeriod = true }
                        .tint(.primary)
                        .accessibilityIdentifier("period.calendar")
                }
            }
            #if compiler(>=6.4)
            if #available(iOS 27, *) {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task { await refresh() }
                    } label: {
                        Label(tr("Refresh"), systemImage: "arrow.clockwise")
                    }
                    .keyboardShortcut("r", modifiers: .command)
                    .disabled(refreshing)
                    .tint(.primary)
                    .accessibilityIdentifier("overview.refresh")
                }
                .visibilityPriority(.low)
            }
            #endif
        }
    }

    private func refresh() async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        app.retry += 1
        await app.refresh()
    }

    private var summary: some View {
        VStack(alignment: .leading, spacing: 12) {
            if app.period != .null {
                let row = type.isAccessibilitySize
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                    : AnyLayout(HStackLayout(alignment: .firstTextBaseline))
                row {
                    Text(tr("Tokens")).font(.headline).foregroundStyle(.readingDetail)
                    if !type.isAccessibilitySize { Spacer() }
                    if app.period["estimated"].yes {
                        Text(tr("Estimated")).font(.caption).foregroundStyle(.readingDetail)
                    }
                }
                let tokens = app.period["totalTokens"]
                // Never split a group of digits over two lines. Keep the full
                // count available to VoiceOver even when only a short form fits.
                ViewThatFits(in: .horizontal) {
                    Text(tokens.formatted).font(.largeTitle).fixedSize()
                    Text(tokens.formatted).font(.title2).fixedSize()
                    Text(tokens.formatted).font(.body).fixedSize()
                    Text(tokens.count?.formatted(.number.notation(.compactName)) ?? tokens.formatted)
                        .font(.title2).minimumScaleFactor(0.8).lineLimit(1)
                }
                .fontWeight(.semibold).monospacedDigit()
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(tr("Tokens") + " " + tokens.formatted)
                .accessibilityIdentifier("overview.tokens")
                row {
                    Text(tr("Cost"))
                    if !type.isAccessibilitySize { Spacer() }
                    Text(money(app.period["costUsd"]))
                        .font(.title3.weight(.semibold).monospacedDigit())
                        .minimumScaleFactor(0.8)
                }
                .accessibilityElement(children: .combine)
                Divider()
            }
            ViewThatFits(in: .horizontal) {
                HStack { devices.fixedSize(); Spacer(minLength: 12); activity.fixedSize() }
                VStack(alignment: .leading) { devices; activity }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var devices: some View {
        PageShortcut(page: .devices) {
            Label("\(app.stats.onlineCount) / \(app.stats.devices.count) " + tr("Online"), systemImage: "desktopcomputer")
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .font(.subheadline.weight(.medium))
        .accessibilityIdentifier("overview.devices")
    }

    private var activity: some View {
        HStack(spacing: 4) {
            Image(systemName: app.live ? "dot.radiowaves.left.and.right" : "arrow.triangle.2.circlepath")
                .foregroundStyle(app.live ? JiranPalette.healthyText : JiranPalette.warningText)
            Text(tr(app.live ? "Live" : "Reconnecting"))
            if let date = app.updated { Text(date, style: .relative) }
        }
        .font(.footnote).foregroundStyle(.readingDetail)
        .accessibilityElement(children: .combine)
    }
}

// Keep the chart and picker alive while the iPad window crosses the breakpoint.
private struct SummaryLayout<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var type
    @ScaledMetric(relativeTo: .body) private var minimum: CGFloat = 320
    @State private var wide = false
    @ViewBuilder var content: () -> Content

    var body: some View {
        let breakpoint = type.isAccessibilitySize ? CGFloat.infinity : 2 * max(320, minimum) + 32
        let layout = wide ? AnyLayout(HStackLayout(spacing: 32)) : AnyLayout(VStackLayout(spacing: 20))
        layout { content() }
            .frame(maxWidth: .infinity)
            .onGeometryChange(for: Bool.self) { proxy in
                proxy.size.width >= breakpoint
            } action: { wide = $0 }
    }
}

struct TrendPlot: View {
    let days: [Value]
    let compact: Bool
    @Environment(\.money) private var money
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityDifferentiateWithoutColor) private var differentiate
    @State private var cost: Bool
    @State private var selected: String?

    // Swift Charts sends nil when tracking ends. Keep the last inspected
    // reporting date until it scrolls out of the data or the user changes it.
    private var inspection: Binding<String?> {
        Binding(get: { selected }, set: { day in
            if let day { selected = day }
        })
    }

    init(days: [Value], compact: Bool, showCost: Bool = false) {
        self.days = Array(days.suffix(compact ? 7 : 90))
        self.compact = compact
        _cost = State(initialValue: showCost)
    }

    var body: some View {
        let metric = cost ? "cost" : "tokens"
        let selection = days.first { $0.dateKey == selected }
        let points = days.map { day in
            (day: day, value: cost ? money.convert(day[metric]) : day[metric].decimal)
        }
        let amounts = points.compactMap(\.value)
        VStack(alignment: .leading, spacing: 10) {
            if compact {
                if type >= .xxLarge {
                    heading
                    picker
                } else {
                    HStack {
                        heading
                        Spacer(minLength: 12)
                        picker.frame(maxWidth: 168)
                    }
                }
            } else {
                picker
            }
            Chart {
                ForEach(points, id: \.day.dateKey) { point in
                    if let n = point.value {
                        BarMark(x: .value(tr("Date"), point.day.dateKey),
                                y: .value(tr(cost ? "Cost" : "Tokens"), NSDecimalNumber(decimal: n).doubleValue))
                            .foregroundStyle(cost ? JiranPalette.cost : JiranPalette.tokens)
                            .opacity(selection == nil || selection?.dateKey == point.day.dateKey ||
                                     contrast == .increased || differentiate ? 1 : 0.55)
                            .accessibilityLabel(point.day.dateKey)
                            .accessibilityValue(amount(point.day))
                    }
                }
                if let selection {
                    RuleMark(x: .value(tr("Date"), selection.dateKey))
                        .foregroundStyle(.secondary)
                        .accessibilityHidden(true)
                }
            }
            .chartXScale(domain: days.map(\.dateKey))
            .chartYScale(domain: usageDomain(amounts))
            .chartXAxis {
                AxisMarks(preset: .aligned, values: tickDates) { tick in
                    if let date = tick.as(String.self), tickDates.contains(date) {
                        AxisValueLabel(centered: false) { Text(date.suffix(5)).font(.footnote).fixedSize() }
                            .foregroundStyle(.readingDetail)
                    }
                }
            }
            .chartYAxis {
                if amounts.contains(where: { $0 != 0 }) {
                    AxisMarks(values: usageTicks(cost: cost)) { _ in
                        AxisGridLine()
                        AxisValueLabel(format: FloatingPointFormatStyle<Double>.number.notation(.compactName))
                            .font(.footnote)
                            .foregroundStyle(.readingDetail)
                    }
                } else if !amounts.isEmpty {
                    // Keep date selection and distinguish unreported days from zero.
                    AxisMarks(values: [0.0]) { _ in
                        AxisGridLine()
                        AxisValueLabel().font(.footnote).foregroundStyle(.readingDetail)
                    }
                }
            }
            .chartXSelection(value: inspection)
            .chartGesture { proxy in
                // Keep a light tap and horizontal scrubbing on the same date
                // scale. A vertical scroll should not change the reading.
                SpatialTapGesture()
                    .onEnded { proxy.selectXValue(at: $0.location.x) }
                    .simultaneously(with: DragGesture(minimumDistance: 12)
                        .onChanged { value in
                            guard abs(value.translation.width) > abs(value.translation.height) else { return }
                            proxy.selectXValue(at: value.location.x)
                        })
            }
            .onChange(of: selection?.dateKey) { _, key in
                if key == nil { selected = nil }
            }
            .frame(height: compact && !type.isAccessibilitySize ? 156 : 232)
            .accessibilityIdentifier(compact ? "overview.chart" : "history.chart")
            if let day = selection ?? days.last {
                // Reserve a stable line as the system selection follows the finger.
                let reading = day[metric].decimal == nil ? tr("Not reported") : amount(day)
                let layout = type.isAccessibilitySize
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                    : AnyLayout(HStackLayout(alignment: .firstTextBaseline))
                layout {
                    Text(day.dateKey)
                    if !type.isAccessibilitySize { Spacer() }
                    Text(reading).foregroundStyle(.primary).fontWeight(.medium)
                }
                .font(.subheadline.monospacedDigit())
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(day.dateKey)
                .accessibilityValue(tr(cost ? "Cost" : "Tokens") + " " + reading)
                .accessibilityAdjustableAction { direction in
                    guard let index = days.firstIndex(where: { $0.dateKey == day.dateKey }) else { return }
                    let next = index + (direction == .increment ? 1 : -1)
                    if days.indices.contains(next) { selected = days[next].dateKey }
                }
                .accessibilityIdentifier(compact ? "overview.day" : "history.day")
            }
        }
        .frame(maxWidth: .infinity)
    }

    private var tickDates: [String] {
        guard days.count > 2 else { return days.map(\.dateKey) }
        return [days[0].dateKey, days[days.count / 2].dateKey, days[days.count - 1].dateKey]
    }

    private var heading: some View {
        NavigationLink(value: Route.history(showCost: cost)) {
            HStack(spacing: 4) {
                Text(tr("Recent trend")).font(.headline)
                Image(systemName: "chevron.forward").font(.caption.bold()).foregroundStyle(.secondary)
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("overview.history")
    }

    private var picker: some View {
        ChoicePicker(title: tr("Metric"), selection: $cost) {
            Text(tr("Tokens")).tag(false)
            Text(tr("Cost")).tag(true)
        }
        .accessibilityIdentifier(compact ? "overview.metric" : "history.metric")
    }

    private func amount(_ day: Value) -> String {
        cost ? money(day["cost"]) : day["tokens"].formatted
    }
}

extension Value {
    var dateKey: String { self["date"].text }
}
