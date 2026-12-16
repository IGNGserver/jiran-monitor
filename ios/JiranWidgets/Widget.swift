import WidgetKit
import SwiftUI

struct Entry: TimelineEntry { let date:Date; let snapshot:Snapshot? }
struct Provider: TimelineProvider {
    func placeholder(in context:Context)->Entry{Entry(date:.now,snapshot:nil)}
    func getSnapshot(in context:Context,completion:@escaping(Entry)->Void){completion(Entry(date:.now,snapshot:Snapshot.read()))}
    func getTimeline(in context:Context,completion:@escaping(Timeline<Entry>)->Void) {
        let e=Entry(date:.now,snapshot:Snapshot.read())
        let next=Date.now.addingTimeInterval(Double(e.snapshot?.minutes ?? 30)*60)
        completion(Timeline(entries:[e],policy:.after(next)))
    }
}
struct WidgetCard: View {
    let e:Entry
    var body:some View {
        VStack(alignment:.leading,spacing:5) {
            Text("Jiran").font(.caption.bold())
            if let s=e.snapshot {
                Text(s.tokens.formatted()).font(.title2.bold()).monospacedDigit()
                Text(s.cost.map{"\($0) USD"} ?? "••••").font(.caption)
                Text("\(s.online)/\(s.total) online").font(.caption2).foregroundStyle(.secondary)
                if !s.models.isEmpty {Text(s.models.first!).font(.caption2).lineLimit(1)}
            } else {Text("No data")}
        }.frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.leading).padding()
    }
}
struct Today: Widget {
    let kind="today"
    var body:some WidgetConfiguration { StaticConfiguration(kind:kind,provider:Provider()){WidgetCard(e:$0)}.configurationDisplayName("Today").description("Jiran usage").supportedFamilies([.systemSmall,.systemMedium]) }
}
struct QuotaWidget: Widget {
    let kind="quota"
    var body:some WidgetConfiguration { StaticConfiguration(kind:kind,provider:Provider()){WidgetCard(e:$0)}.configurationDisplayName("Quota").supportedFamilies([.systemSmall,.systemMedium,.systemLarge]) }
}
struct TrendWidget: Widget {
    let kind="trend"
    var body:some WidgetConfiguration { StaticConfiguration(kind:kind,provider:Provider()){WidgetCard(e:$0)}.configurationDisplayName("Trend").supportedFamilies([.systemMedium,.systemLarge]) }
}
struct DashboardWidget: Widget {
    let kind="dashboard"
    var body:some WidgetConfiguration { StaticConfiguration(kind:kind,provider:Provider()){WidgetCard(e:$0)}.configurationDisplayName("Dashboard").supportedFamilies([.systemLarge]) }
}
struct ModelsWidget: Widget {
    let kind="models"
    var body:some WidgetConfiguration { StaticConfiguration(kind:kind,provider:Provider()){WidgetCard(e:$0)}.configurationDisplayName("Top models").supportedFamilies([.systemMedium,.systemLarge]) }
}
@main struct JiranWidgets: WidgetBundle { var body:some Widget { Today();QuotaWidget();TrendWidget();DashboardWidget();ModelsWidget() } }
