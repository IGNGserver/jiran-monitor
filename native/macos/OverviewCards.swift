import AppKit
import SwiftUI
import Charts

// macOS 27 gives glass inside the document's clip view an outlined
// selection. Let the scroll view host it on the horizontal floating axis.
// AppKit then scrolls it vertically with the document in the same frame.
// SwiftUI supplies the slot geometry only when laying out the cards.
final class OverviewDocument: NSHostingView<OverviewCards> {
    fileprivate let slots = NSHashTable<TabSlot>.weakObjects()

    override func layout() {
        super.layout()
        // Card moves can leave the slot's local frame unchanged.
        for slot in slots.allObjects { slot.placeGlass() }
    }
}

private final class TabSlot: NSView {
    let glass = NSGlassEffectView()
    private weak var document: OverviewDocument?

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        document?.slots.remove(self)
        glass.removeFromSuperview()
        guard window != nil else { return }
        if #available(macOS 27, *), let scroll = enclosingScrollView,
           let host = scroll.documentView as? OverviewDocument {
            document = host
            host.slots.add(self)
            scroll.addFloatingSubview(glass, for: .horizontal)
        } else {
            addSubview(glass)
        }
        placeGlass()
    }

    override var frame: NSRect {
        didSet { placeGlass() }
    }
    override func layout() {
        super.layout()
        placeGlass()
    }
    func placeGlass() {
        guard let parent = glass.superview, window != nil else { return }
        let slot = convert(bounds, to: parent)
        if glass.frame != slot { glass.frame = slot }
    }
}

// One Regular surface. Let the existing AppKit subclass track the pointer,
// animate selection and handle VoiceOver and the keyboard.
private struct Tabs: NSViewRepresentable {
    let choice: Choice
    let reduce: Bool
    let activate: Activate

    final class Coordinator: NSObject {
        var owner: Tabs
        init(_ owner: Tabs) { self.owner = owner }
        @objc func selectTab(_ control: NSSegmentedControl) {
            let index = control.selectedSegment
            guard owner.choice.titles.indices.contains(index) else { return }
            owner.activate(owner.choice.action + index)
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeNSView(context: Context) -> TabSlot {
        let type = NSClassFromString("JiranSegments") as? NSSegmentedControl.Type ?? NSSegmentedControl.self
        let tabs = type.init()
        tabs.segmentCount = choice.titles.count
        JiranConfigureOverviewSegments(tabs)
        tabs.target = context.coordinator
        tabs.action = #selector(Coordinator.selectTab(_:))
        let slot = TabSlot()
        slot.glass.style = .regular
        slot.glass.contentView = tabs
        return slot
    }
    static func dismantleNSView(_ slot: TabSlot, coordinator: Coordinator) {
        slot.glass.removeFromSuperview()
    }
    func updateNSView(_ slot: TabSlot, context: Context) {
        let glass = slot.glass
        guard let tabs = glass.contentView as? NSSegmentedControl else { return }
        context.coordinator.owner = self
        slot.identifier = NSUserInterfaceItemIdentifier("jiran.overview.choice.\(choice.action)")
        glass.identifier = slot.identifier
        JiranSetOverviewInteraction(glass, !reduce)
        for (i, title) in choice.titles.enumerated() where tabs.label(forSegment: i) != title {
            tabs.setLabel(title, forSegment: i)
            tabs.setToolTip(title, forSegment: i)
        }
        tabs.setAccessibilityLabel(choice.label)
        if tabs.selectedSegment != choice.selected { tabs.selectedSegment = choice.selected }
        // As in the period picker, fit one capsule to the AppKit bezel.
        let radius = ceil(tabs.intrinsicContentSize.height) / 2
        if glass.cornerRadius != radius { glass.cornerRadius = radius }
    }
    func sizeThatFits(_ proposal: ProposedViewSize, nsView: TabSlot, context: Context) -> CGSize? {
        guard let size = nsView.glass.contentView?.intrinsicContentSize else { return nil }
        return CGSize(width: min(proposal.width ?? .infinity, ceil(size.width)), height: ceil(size.height))
    }
}

private extension View {
    func card() -> some View {
        let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
        return self.padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(nsColor: .controlBackgroundColor), in: shape)
            .overlay(shape.strokeBorder(Color(nsColor: .separatorColor), lineWidth: 0.5))
    }
}

@MainActor private enum Icons {
    static var cached = [String:NSImage]()
    static func image(_ key: String) -> NSImage? {
        if let image = cached[key] { return image }
        guard let encoded = overviewIcons[key], let data = Data(base64Encoded: encoded),
              let image = NSImage(data: data) else { return nil }
        image.isTemplate = String(decoding: data, as: UTF8.self).contains("currentColor")
        cached[key] = image
        return image
    }
}

private extension OverviewPalette {
    func status(_ tone: String?) -> (fill: Color, text: Color) {
        switch tone {
        case "ok": return (ok.color, good.color)
        case "warn": return (caution.color, warn.color)
        case "critical": return (critical.color, bad.color)
        default: return (muted.color, muted.color)
        }
    }
}

private struct ReadingBar: View {
    @Environment(\.appearsActive) private var active
    let share: Double
    let tint: Color

    var body: some View {
        // A progress indicator mounted in an inactive window can retain the
        // default accent on activation. Refresh only the passive indicator.
        ProgressView(value: share).tint(tint).controlSize(.small)
            .accessibilityHidden(true).id(active)
    }
}

private struct ReportRow: View {
    let colors: OverviewPalette
    let item: Reading
    private var color: Color {
        guard let hex = item.color, let n = Int(hex.dropFirst(), radix: 16), hex.count == 7 else { return .accentColor }
        return Color(red: Double(n >> 16) / 255, green: Double(n >> 8 & 255) / 255, blue: Double(n & 255) / 255)
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 9) {
                if let icon = item.icon, let image = Icons.image(icon) {
                    Image(nsImage: image).resizable().scaledToFit().frame(width: 22, height: 22).accessibilityHidden(true)
                } else if item.color != nil {
                    Circle().fill(color).frame(width: 9, height: 9)
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.name).fontWeight(.medium).lineLimit(2).truncationMode(.middle)
                    if let note = item.note { Text(note).font(.callout).foregroundStyle(.secondary) }
                }
                Spacer(minLength: 0)
                if let value = item.value {
                    VStack(alignment: .trailing, spacing: 3) {
                        Text(value).fontWeight(.semibold)
                        if let detail = item.detail { Text(detail).font(.callout).foregroundStyle(.secondary) }
                    }.layoutPriority(1)
                }
            }
            if let share = item.share {
                ReadingBar(share: share, tint: color)
            }
            if let meters = item.meters {
                ForEach(meters.indices, id: \.self) { i in
                    let meter = meters[i]
                    let tone = colors.status(meter.stale ? nil : meter.tone)
                    HStack {
                        if !meter.label.isEmpty { Text(meter.label) }
                        ReadingBar(share: meter.share, tint: tone.fill)
                        Text(meter.value).foregroundStyle(tone.text).fontWeight(.semibold).fixedSize()
                    }.font(.callout)
                }
            }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 5)
            .contentShape(Rectangle()).accessibilityElement(children: .combine)
    }
}

private struct DayList: View {
    let days: [Day]
    let model: Overview
    @Binding var isExpanded: Bool

    private func row(_ date: String, _ tokens: String, _ cost: String) -> some View {
        HStack(spacing: 16) {
            Text(date).frame(maxWidth: .infinity, alignment: .leading)
            Text(tokens).frame(maxWidth: .infinity, alignment: .trailing)
            Text(cost).frame(maxWidth: .infinity, alignment: .trailing)
        }.padding(.horizontal, 8).padding(.vertical, 5)
    }

    var body: some View {
        // A single reading surface lets a long table scroll with its card.
        DisclosureGroup(model.details, isExpanded: $isExpanded) {
            let colors = NSColor.alternatingContentBackgroundColors
            VStack(spacing: 0) {
                row(model.dateLabel, model.tokensLabel, model.costLabel)
                    .foregroundStyle(.secondary)
                Divider()
                ForEach(days.reversed().enumerated(), id: \.element.id) { index, day in
                    row(day.date, day.tokenText, day.costText)
                        .background(colors.isEmpty ? Color.clear : Color(nsColor: colors[index % colors.count]))
                        .accessibilityElement(children: .combine)
                        .accessibilityLabel(Text(day.date))
                        .accessibilityValue(Text("\(model.tokensLabel) \(day.tokenText), \(model.costLabel) \(day.costText)"))
                }
            }.frame(maxWidth: 760).padding(.top, 6)
        }.font(.callout)
    }
}

private struct Activity: View {
    let model: Overview
    @State private var selected: String?
    @Binding var detailsExpanded: Bool
    var body: some View {
        Chart(model.days) { day in
            if let amount = day.tokens {
                BarMark(x: .value("", day.date), y: .value(model.tokensLabel, amount))
                    .cornerRadius(3).foregroundStyle(model.colors.tokens.color)
                    .accessibilityLabel(day.date).accessibilityValue(day.tokenText)
                if selected == day.date {
                    RuleMark(x: .value("", day.date)).foregroundStyle(.secondary)
                        .annotation(position: .top, overflowResolution: .init(x: .fit(to: .chart), y: .fit(to: .chart))) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(day.date).foregroundStyle(.secondary)
                                Text(day.tokenText + " · " + day.costText)
                            }.font(.callout).fixedSize().padding(7)
                                .background(.regularMaterial, in: .rect(cornerRadius: 7))
                        }
                }
            }
        }
        .chartXScale(domain: model.days.map(\.date))
        .chartXSelection(value: $selected)
        .chartXAxis {
            AxisMarks(values: [model.days.first, model.days.dropFirst(model.days.count / 2).first, model.days.last]
                .compactMap { $0?.date }) { value in
                AxisValueLabel { Text(String((value.as(String.self) ?? "").suffix(5))) }
            }
        }
        .chartYAxis {
            AxisMarks(position: .leading) { _ in
                AxisGridLine()
                AxisValueLabel(format: Decimal.FormatStyle.number.notation(.compactName))
            }
        }.frame(height: 218)
        DayList(days: model.days, model: model, isExpanded: $detailsExpanded)
    }
}

// One drawing and one hover region for the calendar. The disclosure
// exposes the same values as individually readable rows for VoiceOver.
private struct CalendarGrid: View {
    let model: Overview
    @State private var hint = ""
    var body: some View {
        let cost = model.metric?.selected == 1
        let values = model.heat.map { cost ? $0.cost : $0.tokens }
        let peak = max(1, values.compactMap { $0 }.max() ?? 0)
        let columns = max(1, (model.start + values.count + 6) / 7)
        HStack(spacing: 6) {
            VStack(alignment: .trailing, spacing: 0) {
                ForEach(0..<7, id: \.self) { row in
                    Text(model.weekdays[row]).font(.caption).foregroundStyle(.secondary).frame(height: 17)
                }
            }.fixedSize()
            GeometryReader { proxy in
                let step = proxy.size.width / CGFloat(columns)
                Canvas { context, _ in
                    let tint = (cost ? model.colors.cost : model.colors.tokens).color
                    for (i, amount) in values.enumerated() {
                        let slot = model.start + i
                        let box = CGRect(x: CGFloat(slot / 7) * step, y: CGFloat(slot % 7) * 17 + 1,
                                         width: max(1, step - 3), height: 14)
                        let weight = sqrt(max(0, amount ?? 0) / peak)
                        let ink = amount == nil ? Color.secondary.opacity(0.1) : tint.opacity(0.13 + 0.87 * weight)
                        context.fill(Path(roundedRect: box, cornerRadius: 3), with: .color(ink))
                    }
                }.onContinuousHover { phase in
                    guard case .active(let point) = phase, step > 0 else { hint = ""; return }
                    let index = Int(point.x / step) * 7 + Int(point.y / 17) - model.start
                    guard model.heat.indices.contains(index) else { hint = ""; return }
                    let day = model.heat[index]
                    hint = day.date + " · " + day.tokenText + " · " + day.costText
                }.help(hint)
            }.frame(maxWidth: CGFloat(columns) * 19, minHeight: 119, maxHeight: 119)
        }.accessibilityHidden(true)
    }
}

struct OverviewCards: View {
    let model: Overview
    let width, gutter: CGFloat
    let reduce: Bool
    @Bindable var disclosures: OverviewDisclosures
    let activate: Activate

    private func action(_ index: Int?, @ViewBuilder label: () -> some View) -> some View {
        Group {
            if let index { Button { activate(index) } label: { label() }.buttonStyle(.plain) }
            else { label() }
        }
    }

    private func panel(_ data: Panel, @ViewBuilder content: () -> some View = { EmptyView() }) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(data.title).font(.headline).accessibilityAddTraits(.isHeader)
                if !data.meta.isEmpty { Text(data.meta).font(.callout).foregroundStyle(.secondary) }
                Spacer()
                if let index = data.action {
                    Button { activate(index) } label: {
                        HStack { Text(data.link); Image(systemName: "arrow.up.right") }
                    }.buttonStyle(.link)
                }
            }
            if !data.message.isEmpty {
                Text(data.message).foregroundStyle(model.colors.status(data.attention).text)
            }
            if let retry = data.retry, let index = retry.action {
                Button(retry.name) { activate(index) }
            }
            content()
            ForEach(data.rows.indices, id: \.self) { i in
                let row = data.rows[i]
                if i > 0 { Divider() }
                action(row.action) { ReportRow(colors: model.colors, item: row) }.help(row.name)
            }
        }.card()
    }

    @ViewBuilder private var filterButtons: some View {
        ForEach(model.filters.indices, id: \.self) { i in
            let chip = model.filters[i]
            if let index = chip.action {
                Button { activate(index) } label: {
                    HStack(spacing: 5) {
                        Text(chip.name).lineLimit(1).truncationMode(.middle)
                        if chip.detail != nil { Image(systemName: "xmark").imageScale(.small) }
                    }
                }.help(chip.detail ?? chip.name)
            }
        }
        if !model.filterCount.isEmpty { Text(model.filterCount).foregroundStyle(.secondary) }
    }

    private var hero: some View {
        HStack(alignment: .top, spacing: 16) {
            ForEach(model.hero.indices, id: \.self) { i in
                let row = model.hero[i]
                if i > 0 { Divider() }
                VStack(alignment: .leading, spacing: 5) {
                    Text(row.name).foregroundStyle(.secondary)
                    Text(row.value ?? "—").font(.title).fontWeight(.semibold).lineLimit(1).minimumScaleFactor(0.65)
                        .help(row.detail ?? row.value ?? "—")
                    if let note = row.note { Text(note).font(.callout).foregroundStyle(.secondary) }
                }.frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
            }
        }.fixedSize(horizontal: false, vertical: true).card()
    }

    private var summary: some View {
        let layout = width >= 1000 || (width >= 680 && (width < 860 || model.devices.rows.count + model.limits.rows.count <= 4))
            ? AnyLayout(HStackLayout(alignment: .top, spacing: 20)) : AnyLayout(VStackLayout(spacing: 18))
        return VStack(alignment: .leading, spacing: 10) {
            layout {
                VStack(alignment: .leading, spacing: 12) {
                    Text(model.summary).font(.headline).accessibilityAddTraits(.isHeader)
                    ForEach(model.stats.indices, id: \.self) { i in
                        HStack {
                            Text(model.stats[i].name).foregroundStyle(.secondary)
                            if i != 0 { Spacer() }
                            Text(model.stats[i].value ?? "—").fontWeight(.semibold)
                            if i == 0, let window = model.window {
                                Spacer()
                                Tabs(choice: window, reduce: reduce, activate: activate)
                            }
                        }
                    }
                }.frame(maxWidth: .infinity)
                VStack(spacing: 10) {
                    HStack {
                        Text(model.range).foregroundStyle(.secondary)
                        if let metric = model.metric { Tabs(choice: metric, reduce: reduce, activate: activate) }
                    }
                    CalendarGrid(model: model)
                }.frame(maxWidth: .infinity)
            }
            DayList(days: model.heat, model: model, isExpanded: $disclosures.calendar)
        }.card()
    }

    var body: some View {
        let wide = width >= 860
        let columns = wide ? AnyLayout(HStackLayout(alignment: .top, spacing: 16)) : AnyLayout(VStackLayout(spacing: 16))
        let paired = (wide ? width >= 960 : width >= 610) && abs(model.tools.rows.count - model.models.rows.count) < 2
        let ranks = paired ? AnyLayout(HStackLayout(alignment: .top, spacing: 16)) : AnyLayout(VStackLayout(spacing: 16))
        let fullSummary = wide && model.devices.rows.count + model.limits.rows.count <= 4
        VStack(alignment: .leading, spacing: 16) {
            if !model.hero.isEmpty { hero }
            if !model.filters.isEmpty {
                ViewThatFits(in: .horizontal) {
                    HStack { filterButtons }.fixedSize()
                    VStack(alignment: .leading) { filterButtons }
                }
            }
            // In a single column, surface the urgent account before charts.
            // In two columns the same action is already visible in Limits.
            ForEach(model.notices.indices.filter { !wide || model.notices[$0].action == nil }, id: \.self) { i in
                let item = model.notices[i]
                action(item.action) {
                    HStack {
                        Image(systemName: "exclamationmark.triangle")
                        Text(item.name)
                        Spacer()
                        if item.action != nil { Image(systemName: "chevron.right") }
                    }.foregroundStyle(model.colors.status(item.color).text)
                        .padding(12).background(.quaternary, in: .rect(cornerRadius: 10))
                }
            }
            columns {
                VStack(spacing: 16) {
                    panel(model.activity) {
                        if !model.days.isEmpty { Activity(model: model, detailsExpanded: $disclosures.activity) }
                    }
                    ranks { panel(model.tools); panel(model.models) }
                    if !fullSummary && !model.heat.isEmpty { summary }
                }
                VStack(spacing: 16) {
                    panel(model.limits)
                    panel(model.devices)
                }.frame(width: wide ? min(420, max(290, width * 0.30)) : nil)
            }
            if fullSummary && !model.heat.isEmpty { summary }
        }
        .padding(.horizontal, gutter).padding(.top, 6).padding(.bottom, 24)
        .fixedSize(horizontal: false, vertical: true)
        // AppKit adopts the final document height before a disclosure finishes
        // animating. Keep the first row anchored on both expansion and collapse.
        .frame(minHeight: 0, maxHeight: .infinity, alignment: .top)
        .environment(\.locale, Locale(identifier: model.locale))
        .monospacedDigit()
        .transaction { if reduce { $0.disablesAnimations = true; $0.animation = nil } }
    }
}
