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
    @ScaledMetric(relativeTo: .body) private var rowHeight: CGFloat = 36
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        if bars.isEmpty {
            Text(tr("No data")).foregroundStyle(.secondary)
        } else if type.isAccessibilitySize {
            ForEach(bars) { bar in
                LabeledContent(bar.name, value: bar.reading)
            }
        } else {
            // Numeric slots align each tick with the center of its bar even on
            // systems that put category labels on bucket boundaries.
            let slots = Array(bars.reversed())
            Chart(Array(slots.enumerated()), id: \.element.id) { index, bar in
                BarMark(xStart: .value(metric, 0.0),
                        xEnd: .value(metric, NSDecimalNumber(decimal: bar.value).doubleValue),
                        y: .value(tr("Name"), index), height: .fixed(rowHeight * 0.52))
                    .foregroundStyle(Color.accentColor.gradient)
                    .cornerRadius(4)
                    .accessibilityLabel(bar.name)
                    .accessibilityValue(metric + " " + bar.reading)
            }
            .chartYScale(domain: -0.5...(Double(slots.count) - 0.5))
            .chartYAxis {
                AxisMarks(preset: .aligned, position: .leading, values: Array(slots.indices)) { point in
                    if let index = point.as(Int.self), slots.indices.contains(index) {
                        AxisValueLabel(centered: false, anchor: .trailing) {
                            Text(slots[index].name).font(.caption).foregroundStyle(.primary)
                                .lineLimit(2).truncationMode(.middle)
                                .frame(maxWidth: 120, alignment: .trailing)
                        }
                    }
                }
            }
            .chartXAxis {
                AxisMarks(values: .automatic(desiredCount: 3)) { value in
                    AxisGridLine()
                    if let n = value.as(Double.self) {
                        AxisValueLabel { Text(n.formatted(.number.notation(.compactName))) }
                    }
                }
            }
            .frame(height: rowHeight * CGFloat(bars.count) + 24)
        }
    }
}
