import SwiftUI
import WidgetKit

struct WidgetPreferences: View {
    @Environment(Workspace.self) private var app
    @AppStorage("minutes") private var minutes = 30
    @AppStorage("hideCost") private var hideCost = false
    @Environment(\.dynamicTypeSize) private var type
    @State private var kind: CardKind = UIDevice.current.userInterfaceIdiom == .pad ? .dashboard : .today

    var body: some View {
        let snapshot = app.widgetSnapshot()
        Surface(wide: true) {
            ReadingPair {
                VStack(alignment: .leading, spacing: 18) {
                    Card {
                        status
                        Divider()
                        Toggle(isOn: $hideCost) {
                            Label(tr("Hide cost"), systemImage: "eye.slash")
                        }
                        .accessibilityIdentifier("widgets.hideCost")
                        Text(tr("Widget privacy")).font(.footnote).foregroundStyle(.readingDetail)
                    }
                    Card(tr("Add to Home Screen"), symbol: "plus.rectangle.on.rectangle") {
                        if app.widgetSync == .unavailable {
                            Text(tr("Widget signing help")).foregroundStyle(.readingDetail)
                            if let group = Bundle.main.object(forInfoDictionaryKey: "JiranAppGroup") as? String {
                                Text(group).font(.footnote.monospaced()).textSelection(.enabled)
                            }
                        } else {
                            VStack(alignment: .leading, spacing: 10) {
                                Label(tr("Widget add steps"), systemImage: "1.circle")
                                Label(tr("Widget find app"), systemImage: "2.circle")
                                Label(tr("Widget select size"), systemImage: "3.circle")
                            }
                            .font(.subheadline)
                            .lineLimit(nil)
                            .fixedSize(horizontal: false, vertical: true)
                            Text(tr("Widget refresh help")).font(.footnote).foregroundStyle(.readingDetail)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    if app.widgetSync != .unavailable {
                        Card {
                            Stepper(value: $minutes, in: 15...180, step: 15) {
                                LabeledContent(tr("Refresh"), value: Duration.seconds(minutes * 60)
                                    .formatted(.units(allowed: [.minutes], width: .wide)))
                                .foregroundStyle(.primary, .readingDetail)
                            }
                            .accessibilityIdentifier("widgets.interval")
                            Text(tr("Widget schedule")).font(.footnote).foregroundStyle(.readingDetail)
                        }
                    }
                }
                Card {
                    let layout = type >= .xxLarge ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
                                                  : AnyLayout(HStackLayout())
                    layout {
                        SectionTitle(title: tr("Widget preview"), symbol: "square.grid.2x2")
                        if type < .xxLarge { Spacer() }
                        Menu {
                            Picker(tr("Widget preview"), selection: $kind) {
                                ForEach(CardKind.allCases, id: \.self) { item in
                                    Text(tr(item.title)).tag(item)
                                }
                            }
                        } label: {
                            FilterLabel(tr(kind.title), systemImage: "chevron.up.chevron.down")
                        }
                        .controlSize(.large)
                        .buttonStyle(.bordered)
                        .tint(.primary)
                        .accessibilityLabel(tr("Widget preview"))
                        .accessibilityValue(tr(kind.title))
                        .accessibilityIdentifier("widgets.kind")
                    }
                    Divider()
                    WidgetContent(kind: kind, family: kind.families.last ?? .systemMedium,
                                  snapshot: snapshot, date: app.now)
                        .frame(minHeight: kind == .trend ? 180 : nil, alignment: .topLeading)
                        .accessibilityElement(children: .contain)
                        .accessibilityIdentifier("widgets.preview")
                }
            }
        }
        .navigationTitle(tr("Widgets"))
        .onChange(of: minutes) { app.publish(force: true) }
        .onChange(of: hideCost) { app.publish(force: true, hideCostChanged: hideCost) }
    }

    @ViewBuilder private var status: some View {
        switch app.widgetSync {
        case .unavailable:
            SectionTitle(title: tr("Widget preview only"), symbol: "info.circle")
            Text(tr("Widget group required")).font(.subheadline).foregroundStyle(.readingDetail)
        case .waiting:
            Label(tr("Waiting for widget data"), systemImage: "clock").foregroundStyle(.readingDetail)
        case .saved(let received):
            LabeledContent {
                Text(received, format: .dateTime.month().day().hour().minute())
                    .monospacedDigit().foregroundStyle(.readingDetail)
            } label: {
                Label(tr("Widget data saved"), systemImage: "checkmark.circle")
            }
        case .failed:
            Label(tr("Widget save failed"), systemImage: "exclamationmark.triangle")
            Button(tr("Retry")) { app.publish(force: true, hideCostChanged: hideCost) }.filterActions()
        }
    }
}
