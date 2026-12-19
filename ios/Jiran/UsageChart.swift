import SwiftUI
import Charts

// Categories are keyed by ID. Two computers can report the same hostname.
struct UsageBar: Identifiable {
    let id: String
    let name: String
    let value: Decimal
    let reading: String
}

struct UsageChart: View {
    let bars: [UsageBar]
    let metric: String
    @ScaledMetric(relativeTo: .body) private var rowHeight: CGFloat = 52
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        if bars.isEmpty {
            Text(tr("No data")).foregroundStyle(.secondary)
        } else if type.isAccessibilitySize {
            ForEach(bars) { bar in
                LabeledContent(bar.name, value: bar.reading)
            }
        } else {
            // Use stable IDs and numeric tick positions. Category labels can
            // repeat and the Y axis grows from bottom to top.
            let slots = Array(bars.reversed())
            Chart(Array(slots.enumerated()), id: \.element.id) { index, bar in
                BarMark(
                    xStart: .value(metric, 0.0),
                    xEnd: .value(metric, NSDecimalNumber(decimal: bar.value).doubleValue),
                    y: .value(tr("Name"), index)
                )
                .accessibilityLabel(bar.name)
                .accessibilityValue(metric + " " + bar.reading)
            }
            .chartYScale(domain: -0.5...(Double(slots.count) - 0.5))
            .chartYAxis {
                AxisMarks(preset: .aligned, position: .leading, values: Array(slots.indices)) { tick in
                    if let i = tick.as(Int.self), slots.indices.contains(i) {
                        AxisValueLabel(centered: false, anchor: .trailing) {
                            Text(slots[i].name).font(.footnote).foregroundStyle(.primary).lineLimit(2).truncationMode(.middle)
                                .frame(maxWidth: 120, alignment: .trailing)
                        }
                    }
                }
            }
            .chartXAxis {
                AxisMarks(values: .automatic(desiredCount: 3)) { tick in
                    AxisGridLine()
                    AxisValueLabel(format: FloatingPointFormatStyle<Double>.number.notation(.compactName))
                        .font(.footnote)
                }
            }
            .frame(height: rowHeight * CGFloat(max(bars.count, 3)) + 32)
        }
    }
}
