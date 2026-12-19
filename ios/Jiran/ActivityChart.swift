import SwiftUI
import Charts

struct ActivityGrid {
    struct Day: Identifiable {
        let id: String
        let week: Int
        let weekday: Int
        let tokens: Int64?

        var reading: String {
            tokens.map { tr("Tokens") + " " + $0.formatted() } ?? tr("No data")
        }
    }

    let days: [Day]
    let weeks: [String]

    func day(week: Int, weekday: Int) -> Day? {
        guard weeks.indices.contains(week), (0...6).contains(weekday) else { return nil }
        let index = week * 7 + weekday
        return days.indices.contains(index) ? days[index] : nil
    }

    init(days: [Value], clock: FleetClock, now: Date) {
        let calendar = clock.calendar
        let today = calendar.startOfDay(for: now)
        let offset = (calendar.component(.weekday, from: today) + 5) % 7
        let index = Dictionary(days.map { ($0.dateKey, $0["tokens"].count) }, uniquingKeysWith: { _, last in last })
        var rows = [Day]()
        var weeks = [String]()
        // Monday aligned, including the current partial week. Use calendar
        // days in the Hub time zone even when daylight saving time changes.
        for i in 0...(52 * 7 + offset) {
            guard let date = calendar.date(byAdding: .day, value: i - 52 * 7 - offset, to: today) else { continue }
            let key = clock.day(date)
            if i.isMultiple(of: 7) { weeks.append(key) }
            rows.append(Day(id: key, week: i / 7, weekday: i % 7, tokens: index[key] ?? nil))
        }
        self.days = rows
        self.weeks = weeks
    }
}

struct ActivityChart: View {
    let grid: ActivityGrid
    @Environment(\.locale) private var locale
    @State private var selected: String?

    init(days: [Value], clock: FleetClock, now: Date) {
        grid = ActivityGrid(days: days, clock: clock, now: now)
    }

    var body: some View {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = locale
        let names = calendar.shortWeekdaySymbols
        let weekdays = Array(names.dropFirst()) + names.prefix(1)
        let current = grid.days.first { $0.id == selected } ?? grid.days.last
        return VStack(alignment: .leading) {
            if let current {
                LabeledContent(current.id, value: current.reading)
                    .monospacedDigit()
                    .accessibilityIdentifier("activity.reading")
            }
            GeometryReader { bounds in
                let columns = max(3, Int((bounds.size.width - 52) / 44))
                Chart(grid.days) { day in
                    let x = Double(day.week)
                    let y = Double(6 - day.weekday)
                    let cell = RectangleMark(
                        xStart: .value(tr("Date"), x - 0.5), xEnd: .value(tr("Date"), x + 0.5),
                        yStart: .value(tr("Weekday"), y - 0.5), yEnd: .value(tr("Weekday"), y + 0.5)
                    )
                    .accessibilityLabel(day.id)
                    .accessibilityValue(day.reading)
                    if let tokens = day.tokens {
                        cell.foregroundStyle(by: .value(tr("Tokens"), tokens))
                    } else {
                        cell.foregroundStyle(.quaternary)
                    }
                    if day.id == current?.id {
                        PointMark(x: .value(tr("Date"), x), y: .value(tr("Weekday"), y))
                            .symbol(.cross)
                            .foregroundStyle(Color.primary)
                            .accessibilityHidden(true)
                    }
                }
                .chartLegend(.hidden)
                .chartYScale(domain: -0.5...6.5)
                .chartYAxis {
                    AxisMarks(position: .leading, values: Array(0...6)) { tick in
                        if let row = tick.as(Int.self), (0...6).contains(row) {
                            AxisValueLabel(centered: false, anchor: .trailing) { Text(weekdays[6 - row]).font(.footnote) }
                        }
                    }
                }
                .chartXAxis {
                    AxisMarks(values: .stride(by: 4)) { tick in
                        if let index = tick.as(Int.self), grid.weeks.indices.contains(index) {
                            let anchor: UnitPoint = index == grid.weeks.count - 1 ? .topTrailing : .top
                            AxisValueLabel(centered: false, anchor: anchor) {
                                Text(grid.weeks[index].suffix(5)).font(.footnote).fixedSize()
                            }
                        }
                    }
                }
                .chartXScale(domain: -0.5...(Double(grid.weeks.count) - 0.5))
                .chartScrollableAxes(.horizontal)
                .chartXVisibleDomain(length: Double(columns))
                .chartScrollPosition(initialX: Double(grid.weeks.count - columns) - 0.5)
                .chartGesture { proxy in
                    SpatialTapGesture().onEnded { tap in
                        guard let (x, y) = proxy.value(at: tap.location, as: (Double, Double).self),
                              let day = grid.day(week: Int(x.rounded()), weekday: 6 - Int(y.rounded())) else { return }
                        selected = day.id
                    }
                }
                .accessibilityIdentifier("activity.chart")
            }
            .frame(height: 7 * 44 + 72)
        }
    }
}
