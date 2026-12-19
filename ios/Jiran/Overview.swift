import SwiftUI
import Charts

struct PeriodControls<Extra: View>: View {
    @ViewBuilder var extra: () -> Extra
    @Environment(\.dynamicTypeSize) private var type
    @Environment(Workspace.self) var app
    @State var picking = false
    @State var start = Date.now
    @State var end = Date.now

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
        ViewThatFits(in: .horizontal) {
            filters().labelStyle(.titleAndIcon)
            filters().labelStyle(.titleOnly)
            if app.filter.isEmpty { filters(.deviceSymbol).labelStyle(.titleOnly) }
            filters(.periodTitle).labelStyle(.iconOnly)
            symbols
            ScrollView(.horizontal) { symbols }.scrollClipDisabled()
        }
        .sheet(isPresented:$picking) {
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
                    ToolbarItem(placement:.cancellationAction) { Button(tr("Cancel")) { picking = false } }
                    ToolbarItem(placement:.confirmationAction) {
                        Button(tr("Apply")) {
                            app.start = start; app.end = end; app.scope = .custom; app.filter = ""; picking = false
                        }.disabled(app.clock.day(start) > app.clock.day(end))
                    }
                }
            }.presentationDetents([.medium,.large])
        }
        if (app.period == .null && app.banner.isEmpty) || (app.scope.range && !app.rangeError.isEmpty) {
            LoadError(message: app.scope.range ? app.rangeError : "") { app.retry += 1 }
        }
        if app.scope.range && app.period["coverage"]["head"].text == "missing" {
            Label(tr("Partial data"),systemImage:"exclamationmark.triangle")
                .font(.footnote).foregroundStyle(.orange)
        }
    }
    private var periodTitle: String {
        app.scope == .custom ? app.clock.day(app.start) + " – " + app.clock.day(app.end) : tr(app.scope.rawValue)
    }

    private var scope: some View {
        Menu {
            ForEach(Scope.allCases,id:\.self) { s in
                Button(tr(s.rawValue)) {
                    if s == .custom { start = app.start; end = app.end; picking = true }
                    else { app.scope = s; if s.range { app.filter = "" } }
                }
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
    init() { self.init { EmptyView() } }
}

struct Overview: View {
    @Environment(Workspace.self) private var app
    @Environment(\.money) private var money
    @AppStorage("limitCount") private var limitCount = 3
    @State private var refreshing = false
    @ScaledMetric(relativeTo: .body) private var quotaWidth: CGFloat = 244
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        let days = app.stats.chartDays(app.stats["historyPreview"]["daily"].rows, now: app.now, received: app.updated)
        let quotas = app.stats.quotas
        Surface(wide: true) {
            PeriodControls()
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
                        HStack {
                            SectionTitle(title: tr("Quota"), symbol: "gauge.with.dots.needle.67percent")
                            Spacer()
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
                        LazyVGrid(columns: [GridItem(type >= .xxLarge ? .flexible() : .adaptive(minimum: min(276, quotaWidth)), spacing: 20, alignment: .top)],
                                  alignment: .leading, spacing: 20) {
                            ForEach(Array(quotas.prefix(limitCount).enumerated()), id: \.offset) { _, provider in
                                QuotaRow(provider: provider, compact: true)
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
        #if compiler(>=6.4)
        .toolbar {
            if #available(iOS 27, *) {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task { await refresh() }
                    } label: {
                        Label(tr("Refresh"), systemImage: "arrow.clockwise")
                    }
                    .keyboardShortcut("r", modifiers: .command)
                    .disabled(refreshing)
                    .accessibilityIdentifier("overview.refresh")
                }
                .visibilityPriority(.low)
            }
        }
        #endif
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
                HStack(alignment: .firstTextBaseline) {
                    Text(tr("Tokens")).font(.headline).foregroundStyle(.secondary)
                    Spacer()
                    if app.period["estimated"].yes {
                        Text(tr("Estimated")).font(.caption).foregroundStyle(.secondary)
                    }
                }
                Text(app.period["totalTokens"].formatted)
                    .font(.largeTitle.bold().monospacedDigit()).fontDesign(.rounded)
                    .minimumScaleFactor(0.65).lineLimit(1)
                    .accessibilityLabel(tr("Tokens") + " " + app.period["totalTokens"].formatted)
                    .accessibilityIdentifier("overview.tokens")
                LabeledContent(tr("Cost")) {
                    Text(money(app.period["costUsd"])).foregroundStyle(.primary).monospacedDigit()
                }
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
                .foregroundStyle(app.live ? Color.green : .orange)
            Text(tr(app.live ? "Live" : "Reconnecting"))
            if let date = app.updated { Text(date, style: .relative) }
        }
        .font(.caption).foregroundStyle(.secondary)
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
    @State private var cost: Bool
    @State private var selected: String?

    init(days: [Value], compact: Bool, showCost: Bool = false) {
        self.days = Array(days.suffix(compact ? 7 : 90))
        self.compact = compact
        _cost = State(initialValue: showCost)
    }

    var body: some View {
        let metric = cost ? "cost" : "tokens"
        let selection = days.first { $0.dateKey == selected && $0[metric].decimal != nil }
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
                ForEach(days, id: \.dateKey) { day in
                    if let n = cost ? money.convert(day[metric]) : day[metric].decimal {
                        BarMark(x: .value(tr("Date"), day.dateKey),
                                y: .value(tr(cost ? "Cost" : "Tokens"), NSDecimalNumber(decimal: n).doubleValue))
                            .accessibilityLabel(day.dateKey)
                            .accessibilityValue(amount(day))
                    }
                }
                if let selection {
                    RuleMark(x: .value(tr("Date"), selection.dateKey))
                        .accessibilityHidden(true)
                }
            }
            .chartXScale(domain: days.map(\.dateKey))
            .chartXAxis {
                AxisMarks(preset: .aligned, values: tickDates) { tick in
                    if let date = tick.as(String.self), tickDates.contains(date) {
                        AxisValueLabel(centered: false) { Text(date.suffix(5)).font(.footnote).fixedSize() }
                    }
                }
            }
            .chartYAxis {
                AxisMarks(values: .automatic(desiredCount: 3)) { tick in
                    AxisGridLine()
                    AxisValueLabel(format: FloatingPointFormatStyle<Double>.number.notation(.compactName))
                        .font(.footnote)
                }
            }
            .chartXSelection(value: $selected)
            .frame(height: compact && !type.isAccessibilitySize ? 136 : 224)
            .accessibilityIdentifier(compact ? "overview.chart" : "history.chart")
            if let selection {
                LabeledContent(selection.dateKey, value: amount(selection))
                    .font(.caption.monospacedDigit())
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
    }

    private func amount(_ day: Value) -> String {
        cost ? money(day["cost"]) : day["tokens"].formatted
    }
}

extension Value {
    var dateKey: String { self["date"].text }
}
