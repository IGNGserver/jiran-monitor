import SwiftUI

enum FingerprintInsight {
    static func rows(_ response: Value, reference: String) throws -> [Value] {
        guard response["reference"]["id"].text == reference,
              case .list(let rows) = response["items"], rows.count <= 50,
              Set(rows.map { $0["profileId"].text }).count == rows.count,
              rows.allSatisfy({ FingerprintID.isValid($0["profileId"].text) }) else { throw Failure.invalid }
        return rows
    }

    static func review(_ reference: Value) -> String {
        switch reference["review"].text {
        case "not_checked": tr("fp.insights.reviewNone")
        case "consistent": tr("fp.insights.reviewMatch")
        case "inconclusive": tr("fp.insights.reviewUnknown")
        case "drift_candidate": tr("fp.insights.reviewDrift")
        case "label_mismatch": tr("fp.insights.reviewLabel")
        default: ""
        }
    }

    static func differenceList(_ tasks: Value) -> String {
        let numbers = tasks.rows.compactMap(\.count).filter { (1...6).contains($0) }
        guard !numbers.isEmpty else { return "" }
        let list = numbers.map(String.init).joined(separator: ", ")
        return String(format: tr("fp.insights.differences"), list)
    }

    static func exclusion(_ key: String) -> String {
        switch key {
        case "failed": tr("fp.insights.failed")
        case "unavailable": tr("fp.insights.unavailable")
        case "unscorable": tr("fp.insights.unscorable")
        case "unstable": tr("fp.insights.unstable")
        default: ""
        }
    }

    static func notes(_ row: Value) -> [String] {
        var lines: [String] = []
        let pair = row["patternEvidence"]
        if let first = pair["first"].count, let second = pair["second"].count {
            lines.append(String(format: tr("fp.insights.pair"), first, second) + " " + differenceList(pair["differentTasks"]))
        } else if row["recipe"].text == "comparison_v1", row["alternating"] == .null, (row["runs"].count ?? 0) > 0 {
            lines.append(tr("fp.insights.tooFew"))
        }
        let counts = ["failed", "unavailable", "unscorable", "unstable"].compactMap { key -> String? in
            guard let count = row["excluded"][key].count, count > 0 else { return nil }
            return exclusion(key) + " × " + count.formatted()
        }
        if !counts.isEmpty {
            lines.append(([tr("fp.insights.excluded")] + counts).joined(separator: " · "))
        }
        return lines
    }

    static func rate(_ row: Value, _ numerator: String, _ denominator: String) -> String {
        guard let n = row[numerator].count, let d = row[denominator].count,
              d > 0, n >= 0, n <= d else { return "—" }
        let percent = (Double(n) / Double(d)).formatted(.percent.precision(.fractionLength(0...1)))
        return "\(percent)  ·  \(n)/\(d)"
    }

    static func difference(_ value: Value) -> String {
        guard let ratio = value.double, ratio.isFinite else { return "—" }
        return ratio.formatted(.percent.precision(.fractionLength(0...1)).sign(strategy: .always(includingZero: false)))
    }
}

struct FingerprintInsights: View {
    let feed: FingerprintFeed
    let onRun: (String) -> Void
    @Environment(\.scenePhase) private var phase
    @State private var selected = ""
    @State private var response = Value.null
    @State private var issue = ""
    @State private var retry = 0

    private var pins: [Value] {
        feed.profiles.filter { FingerprintID.isValid($0["referenceId"].text) }
    }

    private var key: String {
        [selected, String(feed.listRevision), String(retry),
         String(phase == .active && !feed.stale && feed.listsLoaded)].joined(separator: "/")
    }

    var body: some View {
        // Keep refresh and cancellation attached to the section even when
        // the footer is outside the lazy scroll view's visible area.
        LazyVStack(alignment: .leading, spacing: 20) {
            Card(tr("Channel quality")) {
                Text(tr("fp.insights.readOnly")).font(.footnote).foregroundStyle(.secondary)
                if pins.isEmpty {
                    Text(tr("fp.insights.setup"))
                } else {
                    Picker(tr("Reference channel"), selection: $selected) {
                        Text(tr("Quality only")).tag("")
                        ForEach(pins, id: \.id) { p in
                            Text(p["name"].text + " · " + p["expectedModel"].text).tag(p["referenceId"].text)
                        }
                    }
                    .pickerStyle(.menu)
                    .accessibilityIdentifier("fp.insights.reference")
                }
                if !issue.isEmpty {
                    LoadError(message: issue) { retry += 1 }
                } else if response == .null {
                    ProgressView(tr("Loading"))
                } else if response["reference"] != .null {
                    let ref = response["reference"]
                    Text([ref["host"].text, ref["expectedModel"].text, FingerprintTime.local(ref["createdAt"].text),
                          ref["inputTotal"].formatted + " Token"].joined(separator: " · "))
                        .font(.footnote).foregroundStyle(.secondary)
                    let review = FingerprintInsight.review(ref)
                    if !review.isEmpty {
                        let at = ref["reviewAt"].text
                        let warning = ["drift_candidate", "label_mismatch"].contains(ref["review"].text)
                        Text((at.isEmpty ? "" : FingerprintTime.local(at) + " · ") + review)
                            .font(.footnote).foregroundStyle(warning ? Color.orange : Color.primary)
                    }
                }
            }
            ForEach(response["items"].rows, id: \.profileId) { row in
                channel(row)
            }
            Card {
                Text(tr("fp.insights.caution")).font(.footnote).foregroundStyle(.secondary)
                DisclosureGroup(tr("How to read the results")) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(tr("fp.insights.criteria"))
                        Text(tr("fp.insights.pattern"))
                        Text(tr("fp.insights.tokens"))
                    }.font(.footnote)
                }
            }
        }
        .onChange(of: pins) { _, next in
            if !next.contains(where: { $0["referenceId"].text == selected }) { selected = "" }
        }
        .task(id: key) {
            let request = key
            let ref = selected
            if response["reference"]["id"].text != ref || phase != .active { response = .null }
            guard phase == .active, !feed.stale, feed.listsLoaded else { return }
            issue = ""
            do {
                let data = try await feed.insights(reference: ref)
                guard !Task.isCancelled, request == key else { return }
                response = data
            } catch {
                guard !Task.isCancelled, request == key else { return }
                response = .null
                issue = FingerprintFeed.describe(error)
            }
        }
    }

    @ViewBuilder
    private func evidence(_ row: Value) -> some View {
        let notes = FingerprintInsight.notes(row)
        let tasks = row["taskAgreement"].rows.filter { ($0["comparable"].count ?? 0) > 0 }
        if !notes.isEmpty || !tasks.isEmpty {
            DisclosureGroup(tr("fp.insights.evidence")) {
                ForEach(notes, id: \.self) { Text($0).font(.footnote) }
                if !tasks.isEmpty {
                    Text(tr("fp.insights.byTask")).font(.footnote).foregroundStyle(.secondary)
                    ForEach(Array(tasks.enumerated()), id: \.offset) { _, item in
                        let title = String(format: tr("Task %lld"), item["task"].count ?? 0)
                        LabeledContent(title, value: FingerprintInsight.rate(item, "matching", "comparable"))
                    }
                }
            }
        }
    }

    private func channel(_ row: Value) -> some View {
        Card(row["name"].text) {
            Text([row["expectedModel"].text, FingerprintPresentation.protocolLabel(row["protocol"].text),
                  FingerprintPresentation.recipeLabel(row["recipe"].text),
                  FingerprintPresentation.presetLabel(row["preset"].text), row["outputCap"].formatted]
                .joined(separator: " · ")).font(.footnote).foregroundStyle(.secondary)
            if row["comparison"].text == "incompatible" {
                Text(tr("Different comparison settings")).foregroundStyle(.secondary)
            }
            if row["alternating"].yes { Label(tr("fp.insights.alternating"), systemImage: "arrow.left.arrow.right").foregroundStyle(.orange) }
            if (row["mixedLabels"].count ?? 0) > 0 { Text(tr("Mixed reported names")).foregroundStyle(.orange) }
            if (row["unexpectedLabels"].count ?? 0) > 0 { Text(FingerprintPresentation.identityLabel("unexpected")).foregroundStyle(.orange) }
            if (row["runs"].count ?? 0) == 0 {
                Text(tr("fp.insights.noRuns")).foregroundStyle(.secondary)
            } else {
                LabeledContent(tr("Batch success"), value: FingerprintInsight.rate(row, "successful", "runs"))
                let latency = row["medianMs"].double.map { $0.rounded().formatted() + " ms" } ?? "—"
                LabeledContent(tr("Median request time"), value: latency)
                if row["recipe"].text != "identity_v1" {
                    let input = row["inputMedian"].double?.formatted() ?? "—"
                    LabeledContent(tr("Input tokens per batch"), value: input)
                }
                if row["comparison"].text == "compatible" {
                    LabeledContent(tr("Answer agreement"), value: FingerprintInsight.rate(row, "matching", "comparable"))
                    LabeledContent(tr("Input token difference"), value: FingerprintInsight.difference(row["inputDelta"]))
                }
                evidence(row)
                DisclosureGroup(tr("Recent checks")) {
                    ForEach(row["recent"].rows.reversed(), id: \.id) { step in
                        Button {
                            onRun(step.id)
                        } label: {
                            let behavior = step["behavior"].text
                            let result = behavior.isEmpty
                                ? FingerprintPresentation.stateLabel(step["ok"].yes ? "completed" : "failed")
                                : FingerprintPresentation.behaviorLabel(behavior)
                            let reason = FingerprintInsight.exclusion(step["exclusion"].text)
                            let differences = FingerprintInsight.differenceList(step["changedTasks"])
                            VStack(alignment: .leading, spacing: 3) {
                                LabeledContent(FingerprintTime.local(step["at"].text), value: result)
                                if !reason.isEmpty && step["ok"].yes { Text(reason).font(.footnote) }
                                if !differences.isEmpty { Text(differences).font(.footnote) }
                            }
                        }
                        .disabled(!FingerprintID.isValid(step.id))
                    }
                }
            }
        }
        .monospacedDigit()
    }
}

private extension Value {
    var profileId: String { self["profileId"].text }
}
