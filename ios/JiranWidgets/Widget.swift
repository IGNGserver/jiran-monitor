import WidgetKit
import SwiftUI

struct Entry: TimelineEntry {
    let date: Date
    let snapshot: Snapshot?
    var available = true
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, snapshot: nil) }

    private func current() -> Entry {
        Entry(date: .now, snapshot: Snapshot.read(), available: Snapshot.file != nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(current())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let entry = current()
        guard let snapshot = entry.snapshot, !snapshot.stale(entry.date) else {
            // The app requests a reload after the next successful write.
            completion(Timeline(entries: [entry], policy: .never))
            return
        }
        let next = entry.date.addingTimeInterval(Double(max(15, snapshot.minutes)) * 60)
        let expired = Entry(date: snapshot.expiry, snapshot: snapshot)
        let changes = snapshot.quotaTransitions(after: entry.date).map { Entry(date: $0, snapshot: snapshot) }
        completion(Timeline(entries: [entry] + changes + [expired], policy: .after(min(next, snapshot.expiry))))
    }
}

struct WidgetCard: View {
    let entry: Entry
    let kind: CardKind
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let appearance = entry.snapshot?.appearance
        let dark = appearance == "dark" || (appearance != "light" && scheme == .dark)
        WidgetContent(kind: kind, family: family, snapshot: entry.snapshot, date: entry.date, available: entry.available)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .containerBackground(.background, for: .widget)
            .environment(\.colorScheme, dark ? .dark : .light)
            .widgetURL(URL(string: "jiran://" + (entry.available ? kind.rawValue : "widgets")))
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
