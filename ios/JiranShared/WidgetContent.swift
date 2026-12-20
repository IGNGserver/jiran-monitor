import SwiftUI
import WidgetKit
import Charts

enum CardKind: String, CaseIterable {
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

// The extension and the in-app preview use the same display-only snapshot.
// WidgetKit owns the actual Home Screen margins, rendering mode and material.
struct WidgetContent: View {
    let kind: CardKind
    let family: WidgetFamily
    let snapshot: Snapshot?
    let date: Date
    var available = true

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(tr("brand.name")).foregroundStyle(.tint).widgetAccentable()
                Text(tr(kind.title))
                Spacer()
                if let snapshot, family != .systemSmall {
                    Text(snapshot.timestamp, style: .time).foregroundStyle(.secondary)
                }
            }
            .font(family == .systemLarge ? .subheadline.bold() : .caption.bold()).lineLimit(1)
            if !available {
                Label(tr("Widget unavailable"), systemImage: "exclamationmark.circle").font(.caption)
            } else if let snapshot {
                if snapshot.stale(date) {
                    Label(tr("Refresh in app"), systemImage: "clock.arrow.circlepath").font(.caption)
                } else {
                    readings(snapshot).privacySensitive()
                }
            } else {
                Text(tr("No data")).foregroundStyle(.secondary)
            }
        }
        .tint(JiranAccent.resolve(snapshot?.accent ?? "system"))
    }

    @ViewBuilder private func readings(_ snapshot: Snapshot) -> some View {
        switch kind {
        case .today: today(snapshot)
        case .models: models(snapshot, limit: family == .systemLarge ? 5 : 3)
        case .quota: quotas(snapshot, limit: family == .systemLarge ? 4 : 2)
        case .trend: trend(snapshot)
        case .dashboard:
            today(snapshot)
            trend(snapshot)
            models(snapshot, limit: 2)
            quotas(snapshot, limit: 1)
        }
    }

    @ViewBuilder private func today(_ snapshot: Snapshot) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                Text(snapshot.tokens.formatted()).fixedSize()
                Text(snapshot.tokens.formatted(.number.notation(.compactName)))
            }
            .font(.title2.bold().monospacedDigit()).fontDesign(.rounded)
            if family != .systemSmall {
                Text(tr("Tokens")).font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(tr("Tokens") + " " + snapshot.tokens.formatted())
        let cost = snapshot.cost.map { snapshot.money(.number($0)) } ?? "—"
        let hidden = snapshot.costHidden == true
        let inline = family != .systemSmall
        let layout = inline ? AnyLayout(HStackLayout(alignment: .firstTextBaseline))
                            : AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
        layout {
            Text(hidden ? "••••" : cost)
                .font(.subheadline.weight(.medium).monospacedDigit())
                .accessibilityLabel(hidden ? tr("Cost hidden") : tr("Cost") + " " + cost)
                .accessibilityIdentifier("widgets.cost")
            if inline { Spacer(minLength: 4) }
            Label("\(snapshot.online)/\(snapshot.total) " + tr("Online"), systemImage: "desktopcomputer")
                .font(.caption).foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private func models(_ snapshot: Snapshot, limit: Int) -> some View {
        if snapshot.models.isEmpty { Text(tr("No data")) }
        ForEach(snapshot.models.prefix(limit),id:\.self) { model in
            Text(model).font(.subheadline.monospacedDigit()).lineLimit(1).truncationMode(.middle)
        }
    }

    @ViewBuilder private func quotas(_ snapshot: Snapshot, limit: Int) -> some View {
        if snapshot.quotas.isEmpty { Text(tr("No data")) }
        ForEach(Array(snapshot.quotas.prefix(limit).enumerated()),id:\.offset) { _, quota in
            VStack(alignment:.leading,spacing:2) {
                HStack {
                    Text(quota.title).lineLimit(1)
                    Spacer()
                    if let usage = quota.usage {
                        Text(quotaReading(usage)).fixedSize()
                    } else { Text(quota.status) }
                }
                if let usage = quota.usage {
                    ProgressView(value: min(100, max(0, usage)), total: 100)
                        .tint(usage >= 100 ? Color.red : usage >= 90 ? .orange : .accentColor)
                        .accessibilityHidden(true)
                }
            }.font(family == .systemLarge ? .subheadline : .caption)
        }
    }

    @ViewBuilder private func trend(_ snapshot: Snapshot) -> some View {
        if snapshot.trend.allSatisfy({ $0 == nil }) { Text(tr("No data")) }
        else {
            let clock = FleetClock(snapshot.zone)
            let dates = snapshot.trend.indices.map { index in
                let offset = index + 1 - snapshot.trend.count
                return clock.day(clock.calendar.date(byAdding: .day, value: offset, to: snapshot.timestamp) ?? snapshot.timestamp)
            }
            Chart(snapshot.trend.indices, id: \.self) { day in
                if let count = snapshot.trend[day] {
                    BarMark(x: .value(tr("Date"), dates[day]), y: .value(tr("Tokens"), count))
                        .accessibilityLabel(dates[day])
                        .accessibilityValue(tr("Tokens") + " " + count.formatted())
                }
            }
            .chartXScale(domain: dates)
            .chartXAxis(.hidden)
            .chartYAxis(.hidden)
            .frame(minHeight: 44)
            .accessibilityLabel(tr("Last seven days"))
            let total = snapshot.trend.compactMap { $0 }.reduce(Decimal.zero) { $0+Decimal($1) }
            LabeledContent(tr("Last seven days"), value: total.formatted())
                .font(.caption.monospacedDigit())
        }
    }
}
