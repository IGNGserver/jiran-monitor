import SwiftUI
import Charts

// Categories are keyed by ID. Two computers can report the same hostname.
struct UsageBar: Identifiable {
    let id: String
    let name: String
    let value: Decimal
    let reading: String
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
                    .font(.largeTitle.bold().monospacedDigit()).fontDesign(.rounded)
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
                        .font(.largeTitle.bold().monospacedDigit()).fontDesign(.rounded)
                        .minimumScaleFactor(0.8)
                        .lineLimit(2)
                    Label(title, systemImage: active == nil ? "chart.bar.xaxis" : "checkmark.circle")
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
        let ink = summary == .cost ? JiranPalette.cost : JiranPalette.tokens
        let labelInk = summary == .cost ? JiranPalette.warningText : JiranPalette.blue
        return Chart(Array(slots.enumerated()), id: \.element.id) { index, bar in
            BarMark(
                xStart: .value(metric, 0.0),
                xEnd: .value(metric, NSDecimalNumber(decimal: bar.value).doubleValue),
                y: .value(tr("Name"), index),
                height: .fixed(rowHeight * 0.6)
            )
            .foregroundStyle(ink)
            .opacity(selection == nil || selection == bar.id || contrast == .increased || differentiate ? 1 : 0.55)
            .accessibilityLabel(bar.name)
            .accessibilityValue(metric + " " + bar.reading)
        }
        .chartXScale(domain: xDomain)
        .chartYScale(domain: -0.5...(Double(slots.count) - 0.5))
        .chartYAxis {
            AxisMarks(preset: .aligned, position: .leading, values: Array(slots.indices)) { tick in
                if let i = tick.as(Int.self), slots.indices.contains(i) {
                    AxisValueLabel(centered: false, anchor: .trailing) {
                        let selected = selection == slots[i].id
                        Text(slots[i].name)
                            .font(sizeClass == .regular ? .subheadline : .footnote)
                            .fontWeight(.medium)
                            .underline(selected && (differentiate || contrast == .increased))
                            .foregroundStyle(selected && contrast != .increased && !differentiate ? labelInk : .primary)
                            .lineLimit(2).truncationMode(.middle)
                            .multilineTextAlignment(.trailing)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: labelWidth, alignment: .trailing)
                    }
                }
            }
        }
        .chartXAxis {
            AxisMarks(values: usageTicks(cost: summary == .cost)) { tick in
                AxisGridLine()
                AxisValueLabel(format: FloatingPointFormatStyle<Double>.number.notation(.compactName))
                    .font(.footnote)
                    .foregroundStyle(.readingDetail)
            }
        }
        .frame(height: rowHeight * CGFloat(bars.count) + 32)
        .onGeometryChange(for: CGFloat.self) { proxy in
            max(92, min(188, (proxy.size.width * 0.4).rounded(.down)))
        } action: { labelWidth = $0 }
    }
}
