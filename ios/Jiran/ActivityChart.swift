import SwiftUI
import Charts

struct ActivityGrid {
    struct Day: Identifiable {
        let id: String
        let week: Int
        let weekday: Int
        let tokens: Int64?
        let cost: Decimal?

        func amount(costMetric: Bool) -> Double? {
            costMetric ? cost.map { NSDecimalNumber(decimal: $0).doubleValue } : tokens.map(Double.init)
        }

        func detail(_ money: Money) -> String {
            let values = [tokens == nil ? nil : reading, cost.map { money(.number($0)) }].compactMap { $0 }
            return values.isEmpty ? tr("No data") : values.joined(separator: " · ")
        }

        var reading: String {
            tokens.map { tr("Tokens") + " " + $0.formatted() } ?? tr("No data")
        }
    }

    let days: [Day]
    let weeks: [String]

    // The Mac calendar opens on the last 90 days. Page back without
    // losing any days at the two partial weeks or moving the weekday rows.
    static let pageSize = 90
    var lastPage: Int { max(0, (days.count - 1) / Self.pageSize) }

    func page(_ number: Int) -> ArraySlice<Day> {
        let end = days.count - min(max(0, number), lastPage) * Self.pageSize
        return days[max(0, end - Self.pageSize)..<end]
    }

    func day(week: Int, weekday: Int) -> Day? {
        guard weeks.indices.contains(week), (0...6).contains(weekday) else { return nil }
        let index = week * 7 + weekday
        return days.indices.contains(index) ? days[index] : nil
    }

    init(days: [Value], clock: FleetClock, now: Date) {
        let calendar = clock.calendar
        let today = calendar.startOfDay(for: now)
        let offset = (calendar.component(.weekday, from: today) + 5) % 7
        let index = Dictionary(days.map { ($0.dateKey, $0) }, uniquingKeysWith: { _, last in last })
        var rows = [Day]()
        var weeks = [String]()
        // Monday aligned, including the current partial week. Use calendar
        // days in the Hub time zone even when daylight saving time changes.
        for i in 0...(52 * 7 + offset) {
            guard let date = calendar.date(byAdding: .day, value: i - 52 * 7 - offset, to: today) else { continue }
            let key = clock.day(date)
            if i.isMultiple(of: 7) { weeks.append(key) }
            rows.append(Day(id: key, week: i / 7, weekday: i % 7, tokens: index[key]?["tokens"].count, cost: index[key]?["cost"].decimal))
        }
        self.days = rows
        self.weeks = weeks
    }
}

// A full page spans 13 or 14 weeks. Reserve complete weeks on the
// oldest partial page too, so a single week never expands to fill the card.
struct ActivityGeometry: Equatable {
    let columns: Int
    let pitch: CGFloat
    var side: CGFloat { pitch * 14 / 17 }
    var height: CGFloat { pitch * 7 }
    var width: CGFloat { pitch * CGFloat(columns) }

    init(width: CGFloat, weeks: Int) {
        columns = max(13, weeks)
        pitch = min(34, max(1, floor(width / CGFloat(columns))))
    }
}

struct ActivityChart: View {
    let grid: ActivityGrid
    @Environment(\.locale) private var locale
    @Environment(\.money) private var money
    @State private var selected: String?
    @State private var cost = false
    @State private var page = 0
    @State private var width: CGFloat = 0
    @Environment(\.dynamicTypeSize) private var type
    @Environment(\.colorSchemeContrast) private var contrast

    init(days: [Value], clock: FleetClock, now: Date) {
        grid = ActivityGrid(days: days, clock: clock, now: now)
    }

    var body: some View {
        let days = grid.page(page)
        if let first = days.first, let last = days.last {
            let current = days.first { $0.id == selected } ?? last
            let wide = width >= 690 && type < .xxLarge
            let layout = wide ? AnyLayout(HStackLayout(alignment: .center, spacing: 28))
                              : AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
            let panel = wide ? min(410, width * 0.41) : width
            let available = wide ? width - panel - 28 : width
            let geometry = ActivityGeometry(width: max(0, available - 52), weeks: last.week - first.week + 1)
            layout {
                VStack(alignment: .leading, spacing: 12) {
                    metric
                    period(first.id, last.id)
                    if wide { reading(current, in: days) }
                }
                .frame(width: wide ? panel : nil, alignment: .leading)
                calendar(days, first: first.week, geometry: geometry, current: current)
                    .frame(maxWidth: .infinity)
                if !wide { reading(current, in: days) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        }
    }

    private func reading(_ current: ActivityGrid.Day, in days: ArraySlice<ActivityGrid.Day>) -> some View {
        LabeledContent(current.id) {
            Text(current.detail(money)).foregroundStyle(.readingDetail)
        }
            .monospacedDigit()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(current.id)
            .accessibilityValue(current.detail(money))
            .accessibilityIdentifier("activity.reading")
            .accessibilityAdjustableAction { direction in
                guard let index = days.firstIndex(where: { $0.id == current.id }) else { return }
                let next = index + (direction == .increment ? 1 : -1)
                if days.indices.contains(next) { selected = days[next].id }
            }
    }

    private var metric: some View {
        ChoicePicker(title: tr("Activity"), selection: $cost, showsMenuTitle: false) {
            Text(tr("Tokens")).tag(false)
            Text(tr("Cost") + " · " + money.displayCode).tag(true)
        }
        .accessibilityIdentifier("activity.metric")
    }

    private func period(_ first: String, _ last: String) -> some View {
        HStack(spacing: 6) {
            Button { page += 1; selected = nil } label: {
                Label(tr("Earlier days"), systemImage: "chevron.backward").frame(minWidth: 44, minHeight: 44)
            }
            .disabled(page >= grid.lastPage)
            .accessibilityIdentifier("activity.earlier")
            Text(first + " – " + last)
                .font(.subheadline.monospacedDigit()).foregroundStyle(.readingDetail)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
            Button { page -= 1; selected = nil } label: {
                Label(tr("Later days"), systemImage: "chevron.forward").frame(minWidth: 44, minHeight: 44)
            }
            .disabled(page == 0)
            .accessibilityIdentifier("activity.later")
        }
        .labelStyle(.iconOnly)
    }

    private func calendar(_ days: ArraySlice<ActivityGrid.Day>, first: Int, geometry: ActivityGeometry,
                          current: ActivityGrid.Day) -> some View {
        var cal = Calendar(identifier: .gregorian)
        cal.locale = locale
        let names = cal.shortWeekdaySymbols
        let weekdays = Array(names.dropFirst()) + names.prefix(1)
        let peak = days.compactMap { $0.amount(costMetric: cost) }.max() ?? 0
        let last = first + geometry.columns - 1
        return Chart(days) { day in
            let x = Double(day.week)
            let y = Double(6 - day.weekday)
            RectangleMark(
                x: .value(tr("Date"), x), y: .value(tr("Weekday"), y),
                width: .fixed(geometry.side), height: .fixed(geometry.side)
            )
            .cornerRadius(min(4, geometry.side * 3 / 14))
            .foregroundStyle(shade(day.amount(costMetric: cost), peak: peak))
            .accessibilityLabel(day.id)
            .accessibilityValue(day.detail(money))
            if day.id == current.id {
                PointMark(x: .value(tr("Date"), x), y: .value(tr("Weekday"), y))
                    .symbol(.circle).symbolSize(24)
                    .foregroundStyle(Color.primary)
                    .accessibilityHidden(true)
            }
        }
        .chartPlotStyle { plot in
            plot.frame(width: geometry.width, height: geometry.height)
        }
        .chartYScale(domain: -0.5...6.5, range: .plotDimension(padding: 0))
        .chartYAxis {
            AxisMarks(position: .leading, values: Array(0...6)) { tick in
                if let row = tick.as(Int.self), (0...6).contains(row) {
                    AxisValueLabel(centered: false, anchor: .trailing) { Text(weekdays[6 - row]).font(.caption) }
                            .foregroundStyle(.readingDetail)
                }
            }
        }
        .chartXScale(domain: (Double(first) - 0.5)...(Double(last) + 0.5), range: .plotDimension(padding: 0))
        .chartXAxis {
            AxisMarks(values: Array(stride(from: first + 1, through: last - 1, by: 3))) { tick in
                if let index = tick.as(Int.self), grid.weeks.indices.contains(index) {
                    AxisValueLabel(centered: false) { Text(grid.weeks[index].suffix(5)).font(.caption) }
                        .foregroundStyle(.readingDetail)
                }
            }
        }
        .chartGesture { proxy in
            SpatialTapGesture().onEnded { tap in
                guard let (x, y) = proxy.value(at: tap.location, as: (Double, Double).self),
                      let day = grid.day(week: Int(x.rounded()), weekday: 6 - Int(y.rounded())),
                      days.contains(where: { $0.id == day.id }) else { return }
                selected = day.id
            }
        }
        .frame(width: geometry.width + 48, height: geometry.height + 32)
        .accessibilityIdentifier("activity.chart")
    }

    private func shade(_ value: Double?, peak: Double) -> Color {
        guard let value else { return Color.secondary.opacity(0.10) }
        guard value > 0, peak > 0 else { return Color.secondary.opacity(0.26) }
        let level = min(3, Int(4 * (value / peak)))
        let levels = contrast == .increased ? [0.36, 0.58, 0.8, 1] : [0.20, 0.42, 0.66, 0.92]
        return (cost ? JiranPalette.amber : JiranPalette.tokens).opacity(levels[level])
    }
}
