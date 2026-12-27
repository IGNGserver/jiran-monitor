import WidgetKit
import SwiftUI
import Charts

struct Entry: TimelineEntry {
    let date: Date
    let snapshot: Snapshot?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date:.now,snapshot:nil) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date:.now,snapshot:Snapshot.read()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let entry = Entry(date:.now,snapshot:Snapshot.read())
        let interval = Double(entry.snapshot?.minutes ?? 30)*60
        let clock = FleetClock(entry.snapshot?.zone ?? "")
        let nextDay = clock.calendar.dateInterval(of:.day,for:entry.date)?.end ?? .distantFuture
        let next = min(nextDay,entry.date.addingTimeInterval(interval))
        var entries = [entry]
        if let snapshot = entry.snapshot, !snapshot.stale(entry.date) {
            // WidgetKit may defer a reload. Pre-schedule all local transitions
            // through the lifetime of this snapshot without a network request.
            let expiry = min(nextDay, snapshot.timestamp.addingTimeInterval(interval * 2))
            entries += (snapshot.quotaTransitions(after: entry.date) + [expiry]).map {
                Entry(date: $0, snapshot: snapshot)
            }
        }
        completion(Timeline(entries:entries,policy:.after(next)))
    }
}

enum CardKind: String {
    case today, quota, trend, dashboard, models

    var title: String {
        switch self {
        case .today: "today"
        case .quota: "Quota"
        case .trend: "Trend"
        case .dashboard: "overview"
        case .models: "Models"
        }
    }

    var families: [WidgetFamily] {
        switch self {
        case .today: [.systemSmall,.systemMedium]
        case .quota: [.systemSmall,.systemMedium,.systemLarge]
        case .trend,.models: [.systemMedium,.systemLarge]
        case .dashboard: [.systemLarge]
        }
    }
}

struct WidgetCard: View {
    let entry: Entry
    let kind: CardKind
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let dark = entry.snapshot?.appearance == "dark" || (entry.snapshot?.appearance != "light" && scheme == .dark)
        VStack(alignment:.leading,spacing:6) {
            HStack {
                Text(tr("brand.name")).foregroundStyle(JiranBrand.selection).widgetAccentable()
                Text(tr(kind.title))
                Spacer()
                if let snapshot = entry.snapshot, family != .systemSmall {
                    Text(snapshot.timestamp,style:.time).foregroundStyle(.secondary)
                }
            }.font(.caption.bold()).lineLimit(1)
            if let snapshot = entry.snapshot {
                if snapshot.stale(entry.date) {
                    Label(tr("Refresh in app"),systemImage:"clock.arrow.circlepath").font(.caption)
                } else {
                    switch kind {
                    case .today: today(snapshot)
                    case .models: models(snapshot,limit:family == .systemLarge ? 5 : 3)
                    case .quota: quotas(snapshot,limit:family == .systemLarge ? 4 : 2)
                    case .trend: trend(snapshot)
                    case .dashboard:
                        today(snapshot)
                        trend(snapshot)
                        models(snapshot,limit:2)
                        quotas(snapshot,limit:1)
                    }
                }
            } else { Text(tr("No data")) }
        }
        .frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.topLeading)
        .containerBackground(.background, for: .widget)
        .environment(\.colorScheme,dark ? .dark : .light)
        .widgetURL(URL(string:"jiran://"+kind.rawValue))
    }

    @ViewBuilder private func today(_ snapshot: Snapshot) -> some View {
        Text(snapshot.tokens.formatted()).font(.title2.bold()).monospacedDigit().minimumScaleFactor(0.55).lineLimit(1)
        Text(snapshot.cost.map { snapshot.money(.number($0)) } ?? "••••").font(.caption)
        Text("\(snapshot.online)/\(snapshot.total) "+tr("Online")).font(.caption2).foregroundStyle(.secondary)
    }

    @ViewBuilder private func models(_ snapshot: Snapshot, limit: Int) -> some View {
        if snapshot.models.isEmpty { Text(tr("No data")) }
        ForEach(snapshot.models.prefix(limit),id:\.self) { model in
            Text(model).font(.caption.monospacedDigit()).lineLimit(1).truncationMode(.middle)
        }
    }

    @ViewBuilder private func quotas(_ snapshot: Snapshot, limit: Int) -> some View {
        let rows = snapshot.visibleQuotas(at: entry.date)
        if rows.isEmpty { Text(tr("No data")) }
        ForEach(Array(rows.prefix(limit).enumerated()),id:\.offset) { _, quota in
            let warning = quota.warning(at: entry.date)
            let remaining = quota.usage.map { min(100, max(0, 100 - $0)) }
            let statusInfo = DisplayFormat.limitStatus(remainingPercent: warning == nil ? remaining : nil)
            let tint: Color = switch statusInfo.tone {
            case .critical: .red
            case .warn: .orange
            case .ok: JiranBrand.selection
            case .neutral: .secondary
            }
            VStack(alignment:.leading,spacing:2) {
                HStack {
                    Text(quota.title).lineLimit(1).truncationMode(.middle)
                    Spacer()
                    if let warning {
                        Text(warning).fixedSize()
                    } else if let remaining {
                        Text(String(format: tr("limit.remaining"), (remaining/100).formatted(.percent.precision(.fractionLength(0)))))
                            .monospacedDigit()
                            .fixedSize()
                    } else {
                        Text(quota.absolute ?? quota.status).foregroundStyle(tint).lineLimit(1)
                    }
                }
                if let source = quota.sourceName {
                    Text(source).foregroundStyle(.secondary).lineLimit(1)
                }
                if let remaining {
                    ProgressView(value: remaining, total: 100).tint(tint)
                }
            }.font(.caption2)
        }
    }

    @ViewBuilder private func trend(_ snapshot: Snapshot) -> some View {
        if snapshot.trend.allSatisfy({ $0 == nil }) { Text(tr("No data")) }
        else {
            Chart(snapshot.trend.indices,id:\.self) { day in
                if let count = snapshot.trend[day] {
                    BarMark(x:.value(tr("Date"),Double(day)),y:.value(tr("Tokens"),count))
                        .foregroundStyle(JiranBrand.selection).cornerRadius(3)
                }
            }
            .chartXScale(domain: -0.5...6.5)
            .chartXAxis(.hidden)
            .chartYAxis(.hidden)
            .accessibilityLabel(tr("Last seven days"))
            let total = snapshot.trend.compactMap { $0 }.reduce(Decimal.zero) { $0+Decimal($1) }
            Text(tr("Last seven days")+" · "+total.formatted())
                .font(.caption2)
        }
    }
}

@MainActor private func configuration(_ kind: CardKind) -> some WidgetConfiguration {
    StaticConfiguration(kind:kind.rawValue,provider:Provider()) { entry in
        WidgetCard(entry:entry,kind:kind)
    }.configurationDisplayName(tr(kind.title)).supportedFamilies(kind.families)
}

private struct TodayWidget: Widget {
    var body: some WidgetConfiguration { configuration(.today) }
}
private struct QuotaWidget: Widget {
    var body: some WidgetConfiguration { configuration(.quota) }
}
private struct TrendWidget: Widget {
    var body: some WidgetConfiguration { configuration(.trend) }
}
private struct DashboardWidget: Widget {
    var body: some WidgetConfiguration { configuration(.dashboard) }
}
private struct ModelsWidget: Widget {
    var body: some WidgetConfiguration { configuration(.models) }
}

@main struct JiranWidgets: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        QuotaWidget()
        TrendWidget()
        DashboardWidget()
        ModelsWidget()
    }
}
