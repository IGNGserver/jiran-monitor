import SwiftUI
import Charts

// Categories are keyed by ID. Two computers can report the same hostname.
struct UsageBar: Identifiable {
    let id: String
    let name: String
    let value: Decimal
    let reading: String

    var magnitude: Double { NSDecimalNumber(decimal: value).doubleValue }

    // Keep a proportional mark even if it would be thinner than a pixel.
    // Zero is a real reading, while an unreported value has no mark.
    func needsLabel(in domain: ClosedRange<Double>) -> Bool {
        abs(magnitude) < (domain.upperBound - domain.lowerBound) * 0.01
    }
}

// Swift Charts chooses the ticks. Keep the axis at zero and leave a little
// headroom for the largest mark, including in a zero-only or negative series.
func usageDomain(_ values: [Decimal]) -> ClosedRange<Double> {
    let low = min(0, values.min() ?? 0)
    let high = max(0, values.max() ?? 0)
    guard low != high else { return 0...1 }
    return (NSDecimalNumber(decimal: low).doubleValue * 1.05)...(NSDecimalNumber(decimal: high).doubleValue * 1.05)
}

// Token counts are discrete, even on a chart whose maximum is just one.
// Prices can be much smaller than a single unit of currency.
func usageTicks(cost: Bool) -> AxisMarkValues {
    cost ? .automatic(desiredCount: 3) : .automatic(minimumStride: 1.0, desiredCount: 3)
}

// Keep the two headings aligned only when the comparison and list are
// side by side and the system picker occupies the title row.
struct UsageComparison<Rows: View>: View {
    let title: String
    let listTitle: String
    let bars: [UsageBar]
    let rowCount: Int
    let canCompareCost: Bool
    @Binding var cost: Bool
    let identifier: String
    @ViewBuilder var rows: () -> Rows

    @Environment(\.money) private var money
    @Environment(\.dynamicTypeSize) private var type
    @ScaledMetric(relativeTo: .body) private var pickerWidth: CGFloat = 224
    @ScaledMetric(relativeTo: .headline) private var titleWidth: CGFloat = 128
    @State private var headerSize: CGSize = .zero

    private let gap: CGFloat = 16
    private var inline: Bool {
        canCompareCost && type < .xxLarge && headerSize.width >= pickerWidth + titleWidth + gap
    }

    var body: some View {
        let byCost = cost && canCompareCost
        ReadingPair { sideBySide in
            Card {
                header
                if bars.isEmpty {
                    Text(tr("Metric unavailable")).foregroundStyle(.readingDetail)
                } else {
                    UsageChart(bars: Array(bars.prefix(8)), metric: tr(byCost ? "Cost" : "Tokens"),
                               summary: byCost ? .cost : .usage)
                    if bars.count > 8 { Text(tr("First eight")).font(.footnote).foregroundStyle(.readingDetail) }
                    if bars.count < rowCount {
                        Label(tr("Some missing readings"), systemImage: "info.circle")
                            .font(.footnote).foregroundStyle(.readingDetail)
                    }
                }
            }
            .accessibilityIdentifier(identifier + ".comparison")
            Card {
                SectionTitle(title: listTitle, symbol: nil)
                    .accessibilityIdentifier(identifier + ".listTitle")
                    .frame(minHeight: sideBySide && inline ? headerSize.height : nil)
                LazyVStack(spacing: 12, content: rows)
            }
        }
    }

    private var header: some View {
        let layout = inline ? AnyLayout(HStackLayout(spacing: gap))
                            : AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
        return layout {
            SectionTitle(title: title, symbol: nil)
                .accessibilityIdentifier(identifier + ".chartTitle")
                .frame(maxWidth: .infinity, alignment: .leading)
            if canCompareCost {
                ChoicePicker(title: tr("Metric"), selection: $cost) {
                    Text(tr("Tokens")).tag(false)
                    Text(tr("Cost") + " · " + money.displayCode).tag(true)
                }
                .frame(width: inline ? pickerWidth : nil)
                .accessibilityIdentifier(identifier + ".metric")
            }
        }
        .onGeometryChange(for: CGSize.self) { $0.size } action: { headerSize = $0 }
    }
}

struct UsageChart: View {
    let bars: [UsageBar]
    let metric: String
    enum Summary: String { case usage = "Highest usage", cost = "Highest cost" }
    var summary: Summary?
    @State private var selection: String?
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityDifferentiateWithoutColor) private var differentiate
    @ScaledMetric(relativeTo: .body) private var rowHeight: CGFloat = 52
    @Environment(\.dynamicTypeSize) private var type

    @State private var labelWidth: CGFloat = 120

    var xDomain: ClosedRange<Double> { usageDomain(bars.map(\.value)) }
    var allZero: Bool { !bars.isEmpty && bars.allSatisfy { $0.value == 0 } }

    var body: some View {
        if bars.isEmpty {
            Text(tr("No data")).foregroundStyle(.secondary)
        } else if allZero, let summary, let first = bars.first {
            // A reported zero is a reading. Don't rank the first device by
            // its ID or draw a fictitious scale when there is no magnitude.
            let value = summary == .cost ? first.reading : first.reading + " " + tr("Tokens")
            VStack(alignment: .leading, spacing: 6) {
                Text(value)
                    .font(.title.weight(.semibold).monospacedDigit())
                    .fixedSize(horizontal: false, vertical: true)
                Label(bars.count == 1 ? first.name : tr("All readings zero"), systemImage: "equal.circle")
                    .font(.subheadline).foregroundStyle(.readingDetail)
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("usage.zero")
        } else if type.isAccessibilitySize || allZero {
            ForEach(bars) { bar in
                if type >= .accessibility3 {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(bar.name).font(.headline)
                        Text(bar.reading).monospacedDigit().foregroundStyle(.readingDetail)
                    }
                    .accessibilityElement(children: .combine)
                } else {
                    LabeledContent(bar.name, value: bar.reading)
                }
            }
        } else {
            let slots = Array(bars.reversed())
            if let summary, let leader = bars.first {
                let active = bars.first { $0.id == selection }
                let reading = active ?? leader
                let title = tr(active == nil ? summary.rawValue : "Selected reading") + " · " + reading.name
                VStack(alignment: .leading, spacing: 4) {
                    // Update the number and category in the same frame.
                    Text(reading.reading)
                        .font(.title.weight(.semibold).monospacedDigit())
                        .minimumScaleFactor(0.8)
                        .lineLimit(2)
                    Text(title)
                        .font(.subheadline).foregroundStyle(.readingDetail)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(title)
                .accessibilityValue(metric + " " + reading.reading)
                .accessibilityIdentifier("usage.reading")
                // A native tap leaves the reading visible after lifting a finger.
                // Leave vertical drags available to the surrounding ScrollView.
                plot(slots)
                    .chartGesture { proxy in
                        SpatialTapGesture().onEnded { tap in
                            let y = proxy.value(atY: tap.location.y, as: Double.self)
                            let id = Self.selectedID(at: y, in: slots)
                            selection = selection == id ? nil : id
                        }
                    }
                    .accessibilityIdentifier("usage.chart")
                    .onChange(of: metric) { selection = nil }
                    .onChange(of: active?.id) { _, id in if id == nil { selection = nil } }
            } else {
                plot(slots)
            }
        }
    }

    // A numeric Y axis grows from bottom to top. Keep the category ID,
    // never the position, when a new frame reorders two bars.
    static func selectedID(at position: Double?, in slots: [UsageBar]) -> String? {
        guard let position, position >= -0.5, position <= Double(slots.count) - 0.5, !slots.isEmpty else { return nil }
        let index = min(slots.count - 1, max(0, Int(position.rounded())))
        return slots[index].id
    }

    private func plot(_ slots: [UsageBar]) -> some View {
        let domain = xDomain
        let labelSide: AnnotationPosition = domain.upperBound >= -domain.lowerBound ? .trailing : .leading
        let ink = summary == .cost ? JiranPalette.cost : JiranPalette.tokens
        let labelInk = summary == .cost ? JiranPalette.warningText : JiranPalette.blue
        let labelColor = Color.primary.opacity(contrast == .increased ? 1 : 0.72)
        return Chart(Array(slots.enumerated()), id: \.element.id) { index, bar in
            BarMark(
                xStart: .value(metric, 0.0),
                xEnd: .value(metric, bar.magnitude),
                y: .value(tr("Name"), index),
                height: .fixed(rowHeight * 0.36)
            )
            .foregroundStyle(ink)
            .opacity(selection == nil || selection == bar.id || contrast == .increased || differentiate ? 1 : 0.55)
            .accessibilityLabel(bar.name)
            .accessibilityValue(metric + " " + bar.reading)
            .annotation(position: labelSide, spacing: 6,
                        overflowResolution: .init(x: .fit(to: .plot), y: .disabled)) {
                if bar.needsLabel(in: domain) {
                    Text(bar.reading)
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.readingDetail)
                        .lineLimit(1)
                        .accessibilityHidden(true)
                }
            }
        }
        .chartXScale(domain: domain)
        .chartYScale(domain: -0.5...(Double(slots.count) - 0.5))
        .chartYAxis {
            AxisMarks(preset: .aligned, position: .leading, values: Array(slots.indices)) { tick in
                if let i = tick.as(Int.self), slots.indices.contains(i) {
                    AxisValueLabel(centered: false, anchor: .trailing) {
                        let selected = selection == slots[i].id
                        Text(slots[i].name)
                            .font(sizeClass == .regular ? .footnote : .caption)
                            .fontWeight(selected ? .semibold : .regular)
                            .underline(selected && (differentiate || contrast == .increased))
                            .foregroundStyle(selected && contrast != .increased && !differentiate ? labelInk : labelColor)
                            .lineLimit(2).truncationMode(.middle)
                            .multilineTextAlignment(.trailing)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: labelWidth, alignment: .trailing)
                            .padding(.trailing, 8)
                    }
                }
            }
        }
        .chartXAxis {
            // Keep the final compact number inside the card as type grows.
            AxisMarks(preset: .aligned, values: usageTicks(cost: summary == .cost)) { _ in
                AxisGridLine()
                AxisValueLabel(format: FloatingPointFormatStyle<Double>.number.notation(.compactName),
                               anchor: .top, collisionResolution: .greedy(minimumSpacing: 8))
                    .font(.caption)
                    .foregroundStyle(.readingDetail)
            }
        }
        .frame(height: rowHeight * CGFloat(bars.count) + 32)
        .onGeometryChange(for: CGFloat.self) { proxy in
            max(92, min(188, (proxy.size.width * 0.4).rounded(.down)))
        } action: { labelWidth = $0 }
    }
}
