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

    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        Group {
            if available, let snapshot, !snapshot.stale(date) {
                readings(snapshot)
            } else {
                ViewThatFits(in: .vertical) {
                    VStack(alignment: .leading, spacing: 6) {
                        header
                        message
                    }
                    message.labelStyle(.titleOnly)
                }
            }
        }
        .tint(JiranAccent.resolve(snapshot?.navigationAccent ?? "jiran"))
    }

    private var header: some View {
        let brand = Text(tr("brand.name")).foregroundStyle(.readingDetail).widgetAccentable()
        let title = Text(tr(kind.title))
        return ViewThatFits(in: .horizontal) {
            if let snapshot, family != .systemSmall {
                HStack {
                    brand.fixedSize()
                    title.fixedSize()
                    Spacer(minLength: 4)
                    Text(snapshot.timestamp, style: .time).foregroundStyle(.readingDetail).fixedSize()
                }
            }
            HStack {
                brand.fixedSize()
                title.fixedSize()
                Spacer(minLength: 0)
            }
            title.minimumScaleFactor(0.75)
        }
        .font(family == .systemLarge ? .subheadline.bold() : .caption.bold())
        .lineLimit(1)
    }

    private var message: some View {
        Group {
            if !available {
                Label(tr("Widget unavailable"), systemImage: "exclamationmark.circle")
            } else if snapshot != nil {
                Label(tr("Refresh in app"), systemImage: "clock.arrow.circlepath")
            } else {
                Text(tr("No data")).foregroundStyle(.readingDetail)
            }
        }
        .font(family == .systemSmall && type.isAccessibilitySize ? .caption2.width(.condensed) : .caption)
        .allowsTightening(true)
        .minimumScaleFactor(type.isAccessibilitySize ? 0.65 : 1)
    }

    // WidgetKit supplies the available height after its content margins.
    // Offer progressively shorter arrangements before dropping the header.
    private func card<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            header
            content().privacySensitive()
        }
    }

    @ViewBuilder private func readings(_ snapshot: Snapshot) -> some View {
        switch kind {
        case .today:
            ViewThatFits(in: .vertical) {
                card { today(snapshot) }
                card { today(snapshot, showOnline: false) }
                today(snapshot, showOnline: false).privacySensitive()
            }
        case .models:
            ViewThatFits(in: .vertical) {
                if family == .systemLarge { card { models(snapshot, limit: 5) } }
                card { models(snapshot, limit: 3) }
                card { models(snapshot, limit: 2) }
                card { models(snapshot, limit: 1) }
                models(snapshot, limit: 1).privacySensitive()
            }
        case .quota:
            if snapshot.visibleQuotas(at: date).isEmpty {
                card { Text(tr("No data")).foregroundStyle(.readingDetail) }
            } else {
                ViewThatFits(in: .vertical) {
                    if family == .systemLarge { card { quotaRows(snapshot, limit: 4) } }
                    if family != .systemSmall && snapshot.visibleQuotas(at: date).count > 2 { card { quotaRows(snapshot, limit: 3) } }
                    if snapshot.visibleQuotas(at: date).count > 1 { card { quotaRows(snapshot, limit: 2) } }
                    card { quotaRows(snapshot, limit: 1) }
                    quotaRows(snapshot, limit: 1).fixedSize(horizontal: false, vertical: true).privacySensitive()
                    // Only constrain the size if even a single multiline reading
                    // would overflow without a heading.
                    quotaRows(snapshot, limit: 1)
                        .dynamicTypeSize(...DynamicTypeSize.accessibility3)
                        .privacySensitive()
                }
            }
        case .trend:
            ViewThatFits(in: .vertical) {
                card { trend(snapshot) }
                VStack(alignment: .leading, spacing: 6) { trend(snapshot) }.privacySensitive()
            }
        case .dashboard:
            ViewThatFits(in: .vertical) {
                card {
                    today(snapshot)
                    trend(snapshot)
                    models(snapshot, limit: 2)
                    if !snapshot.visibleQuotas(at: date).isEmpty { quotaRows(snapshot, limit: 1) }
                }
                card {
                    today(snapshot)
                    trend(snapshot)
                }
                card {
                    today(snapshot, showOnline: false)
                    trend(snapshot)
                }
                card { today(snapshot) }
            }
        }
    }

    private func today(_ snapshot: Snapshot, showOnline: Bool = true) -> some View {
        let cost = snapshot.cost.map { snapshot.money(.number($0)) } ?? "—"
        let hidden = snapshot.costHidden == true
        let small = family == .systemSmall
        let compact = small && type.isAccessibilitySize
        let font: Font = compact ? .caption2.width(.condensed) : .subheadline
        let amount = ViewThatFits(in: .horizontal) {
            if let compactCost = snapshot.compactCost {
                Text(cost).fixedSize()
                Text(compactCost)
            } else {
                Text(hidden ? "••••" : cost)
            }
        }
            .font(font.weight(.medium).monospacedDigit())
            .lineLimit(1).allowsTightening(true)
            .minimumScaleFactor(compact ? 0.5 : (type.isAccessibilitySize ? 0.7 : 0.8))
            .accessibilityLabel(hidden ? tr("Cost hidden") : tr("Cost"))
            .accessibilityValue(hidden ? "" : cost)
            .accessibilityIdentifier("widgets.cost")
        let online = Label("\(snapshot.online)/\(snapshot.total) " + tr("Online"), systemImage: "desktopcomputer")
            .font(.caption).foregroundStyle(.readingDetail)
        return VStack(alignment: .leading, spacing: 6) {
            tokens(snapshot.tokens)
            if showOnline {
                ViewThatFits(in: .horizontal) {
                    if !small {
                        HStack(alignment: .firstTextBaseline) {
                            amount.fixedSize()
                            Spacer(minLength: 4)
                            online.fixedSize()
                        }
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        amount
                        online
                    }
                }
            } else { amount }
        }
    }

    private func tokens(_ count: Int64) -> some View {
        let full = count.formatted()
        let compact = count.formatted(.number.notation(.compactName))
        let unit = Text(tr("Tokens")).font(.subheadline).foregroundStyle(.readingDetail)
        return ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(full)
                if family != .systemSmall { unit }
            }.fixedSize()
            if family != .systemSmall {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(compact)
                    unit
                }.fixedSize()
            }
            Text(compact).lineLimit(1).minimumScaleFactor(0.6)
        }
        .font(.title2.bold().monospacedDigit()).fontDesign(.rounded)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isStaticText)
        .accessibilityLabel(tr("Tokens"))
        .accessibilityValue(full)
    }

    @ViewBuilder private func models(_ snapshot: Snapshot, limit: Int) -> some View {
        if snapshot.models.isEmpty { Text(tr("No data")) }
        ForEach(snapshot.models.prefix(limit), id: \.self) { model in
            Text(model).font(.subheadline.monospacedDigit())
                .lineLimit(limit == 1 ? 2 : 1)
                .minimumScaleFactor(type.isAccessibilitySize ? 0.7 : 0.85)
                .truncationMode(.middle)
        }
    }

    private func quotaRows(_ snapshot: Snapshot, limit: Int) -> some View {
        let expanded = family == .systemLarge && kind == .quota
        return VStack(alignment: .leading, spacing: expanded ? 14 : 8) {
            ForEach(Array(snapshot.visibleQuotas(at: date).prefix(limit).enumerated()), id: \.offset) { _, quota in
                WidgetQuotaRow(quota: quota, date: date, small: family == .systemSmall, expanded: expanded)
            }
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
                        .foregroundStyle(JiranPalette.tokens)
                        .accessibilityLabel(dates[day])
                        .accessibilityValue(tr("Tokens") + " " + count.formatted())
                }
            }
            .chartXScale(domain: dates)
            .chartXAxis(.hidden)
            .chartYAxis(.hidden)
            .frame(minHeight: 44, idealHeight: 62)
            .accessibilityLabel(tr("Last seven days"))
            let total = snapshot.trend.compactMap { $0 }.reduce(Decimal.zero) { $0+Decimal($1) }
            LabeledContent(tr(type.isAccessibilitySize ? "7 days" : "Last seven days")) {
                ViewThatFits(in: .horizontal) {
                    Text(total.formatted()).fixedSize()
                    Text(total.formatted(.number.notation(.compactName)))
                }.foregroundStyle(.readingDetail)
            }
            .font(.caption.monospacedDigit())
            .lineLimit(1).minimumScaleFactor(type.isAccessibilitySize ? 0.65 : 0.85)
            .accessibilityLabel(tr("Last seven days"))
            .accessibilityValue(total.formatted())
        }
    }
}

private struct WidgetQuotaRow: View {
    let quota: Snapshot.Quota
    let date: Date
    let small: Bool
    let expanded: Bool
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        let detail = [quota.sourceName, quota.warning(at: date), quota.detail(at: date)].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
        let warning = quota.warning(at: date) != nil || quota.reportStatus.needsAttention
        let value = quota.warning(at: date) ?? quota.usage.map(remainingReading) ?? quota.absolute ?? quota.reading
        let compactTitle = small && type >= .accessibility2
        VStack(alignment: .leading, spacing: expanded ? 5 : 2) {
            if small || type >= .accessibility3 {
                Text(quota.displayTitle)
                    .lineLimit(compactTitle ? 2 : 1, reservesSpace: compactTitle)
                    .truncationMode(.middle)
                    .fontWeight(.medium).minimumScaleFactor(0.7)
                if let usage = quota.usage {
                    HStack(spacing: 4) {
                        if warning {
                            warningIcon.imageScale(.small)
                                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                        }
                        if type < .accessibility2 { meter(usage) }
                        ViewThatFits(in: .horizontal) {
                            Text(remainingReading(usage)).fixedSize()
                            Text(quotaPercent(quotaRemaining(usage))).minimumScaleFactor(0.7)
                        }.lineLimit(1).layoutPriority(1).foregroundStyle(quotaText(used: usage))
                    }
                    if type >= .accessibility2 { meter(usage) }
                } else {
                    Text(value).lineLimit(2).minimumScaleFactor(0.7)
                }
            } else {
                ViewThatFits(in: .horizontal) {
                    HStack {
                        Text(quota.displayTitle).fontWeight(.medium).fixedSize()
                        Spacer(minLength: 4)
                        Text(expanded || quota.warning(at: date) != nil || quota.absolute != nil ? value : quota.reading).fixedSize().foregroundStyle(quota.usage.map(quotaText) ?? .primary)
                    }
                    HStack(spacing: 4) {
                        title
                        Spacer(minLength: 0)
                        if warning && quota.usage != nil { warningIcon }
                        Text(quota.usage.map { quotaPercent(quotaRemaining($0)) } ?? value).lineLimit(1).layoutPriority(1)
                            .foregroundStyle(quota.usage.map(quotaText) ?? .primary)
                    }
                }
                if let usage = quota.usage { meter(usage) }
            }
            if expanded && !detail.isEmpty {
                Text(detail).font(.caption).foregroundStyle(.readingDetail).lineLimit(2)
            }
        }
        .font(compactTitle ? .caption2.leading(.tight) : (expanded ? .subheadline : .caption))
        .monospacedDigit()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(quota.displayTitle)
        .accessibilityValue([detail, value].filter { !$0.isEmpty }.joined(separator: " · "))
        .accessibilityIdentifier("widgets.quota")
    }

    private var title: some View {
        HStack(spacing: 3) {
            Text(quota.title).lineLimit(1).truncationMode(.middle)
            if let number = quota.duplicateNumber {
                Text("#" + number.formatted()).fixedSize()
            }
        }
        .fontWeight(.medium)
    }

    private var warningIcon: some View {
        Image(systemName: "exclamationmark.triangle").foregroundStyle(JiranPalette.warningText)
    }

    private func meter(_ usage: Double) -> some View {
        ProgressView(value: quotaRemaining(usage), total: 100)
            .tint(quotaTint(used: usage))
    }
}
