import AppKit
import SwiftUI

// Only localized display strings and revision-local command indices cross
// into the reader. The renderer retains the actual options and actions.
struct MemberSection: Decodable {
    struct Control: Decodable {
        let title: String
        let action: Int
        let options: [String]?
        let selected: Int?
        let primary: Bool?
    }
    struct Row: Decodable {
        let title, value: String
        let sub, verdict: String?
        let warn: Bool?
    }
    struct Result: Decodable {
        enum Tone: String, Decodable { case ok, warn, neutral }
        let title, score, context, detail: String
        let tone: Tone
        let subjects: [Row]
    }
    let result: Result?
    let title, note: String
    let hint: String?
    let fields, buttons: [Control]
    let metrics, rows: [Row]

    var valid: Bool {
        fields.allSatisfy { field in
            guard let options = field.options, let selected = field.selected else { return false }
            return options.indices.contains(selected) && field.action >= 0 && field.action <= 255 - options.count
        } && buttons.allSatisfy { $0.options == nil && (0..<255).contains($0.action) }
    }
}

// AppKit controls belong to the document itself, so a wheel gesture,
// momentum scroll or scrollbar drag moves them with the surrounding text.
private struct MemberControl: NSViewRepresentable {
    let item: MemberSection.Control
    let activate: Activate

    final class Coordinator: NSObject {
        var owner: MemberControl
        init(_ owner: MemberControl) { self.owner = owner }
        @objc func chooseMemberAction(_ sender: NSButton) {
            let item = owner.item
            if let popup = sender as? NSPopUpButton {
                let index = popup.indexOfSelectedItem
                guard let options = item.options, options.indices.contains(index),
                      index != item.selected, popup.itemTitles == options else { return }
                owner.activate(item.action + index)
            } else {
                owner.activate(item.action)
            }
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSButton {
        let button = item.options == nil ? NSButton() : NSPopUpButton(frame: .zero, pullsDown: false)
        button.target = context.coordinator
        button.action = #selector(Coordinator.chooseMemberAction(_:))
        button.bezelStyle = .glass
        button.borderShape = .capsule
        button.controlSize = .regular
        button.lineBreakMode = .byTruncatingMiddle
        button.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return button
    }

    func updateNSView(_ button: NSButton, context: Context) {
        context.coordinator.owner = self
        button.setAccessibilityLabel(item.title)
        if let popup = button as? NSPopUpButton, let options = item.options {
            if popup.itemTitles != options {
                let menu = NSMenu()
                menu.autoenablesItems = false
                for title in options { menu.addItem(withTitle: title, action: nil, keyEquivalent: "") }
                popup.menu = menu
            }
            popup.selectItem(at: item.selected ?? -1)
        } else {
            button.title = item.title
            button.bezelColor = item.primary == true ? .controlAccentColor : nil
        }
    }
}

struct MembershipDocument: View {
    let sections: [MemberSection]
    let reduce: Bool
    let activate: Activate
    let width: CGFloat
    @Environment(\.colorSchemeContrast) private var contrast
    private var secondary: Color { contrast == .increased ? .primary : .secondary }

    private func columns(_ count: Int) -> [GridItem] {
        Array(repeating: GridItem(.flexible(minimum: 0), spacing: 16, alignment: .topLeading), count: count)
    }

    private func actions(_ buttons: [MemberSection.Control]) -> some View {
        ForEach(buttons.indices, id: \.self) { i in
            MemberControl(item: buttons[i], activate: activate)
        }
    }

    private func scorecard(_ result: MemberSection.Result) -> some View {
        let tint: Color = result.tone == .ok ? .green : result.tone == .warn ? .orange : .accentColor
        let symbol = result.tone == .ok ? "checkmark.circle.fill" : result.tone == .warn ? "exclamationmark.triangle.fill" : "info.circle.fill"
        let compact = width < 760
        let layout = compact ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
                             : AnyLayout(HStackLayout(spacing: 22))
        return layout {
            HStack(spacing: 16) {
                Text(verbatim: result.score)
                    .font(.system(size: width < 440 ? 36 : 46, weight: .bold, design: .rounded))
                    .fixedSize().accessibilityIdentifier("jiran.membership.score")
                VStack(alignment: .leading, spacing: 5) {
                    Text(verbatim: result.context).foregroundStyle(secondary)
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Image(systemName: symbol).foregroundStyle(contrast == .increased ? .primary : tint).accessibilityHidden(true)
                        Text(verbatim: result.title).accessibilityAddTraits(.isHeader)
                    }.font(.system(size: 19, weight: .semibold))
                    Text(verbatim: result.detail).foregroundStyle(secondary)
                }
            }.frame(maxWidth: .infinity, alignment: .leading)
            if !compact { Divider().frame(height: 52) }
            HStack(spacing: compact ? 12 : 22) {
                ForEach(result.subjects.indices, id: \.self) { i in
                    let subject = result.subjects[i]
                    VStack(spacing: 4) {
                        Text(verbatim: subject.title).foregroundStyle(secondary)
                        Text(verbatim: subject.value).font(.system(size: 20, weight: .semibold, design: .rounded))
                    }
                    .frame(minWidth: 48, maxWidth: compact ? .infinity : nil)
                    .accessibilityElement(children: .combine)
                }
            }.fixedSize(horizontal: !compact, vertical: false)
        }
        .padding(16)
        .background(tint.opacity(0.085), in: .rect(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(contrast == .increased ? Color.primary : tint.opacity(0.23)) }
    }

    private func section(_ card: MemberSection, width: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if let result = card.result { scorecard(result) }
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: card.title).font(.system(size: 15, weight: .semibold)).accessibilityAddTraits(.isHeader)
                Text(verbatim: card.note).foregroundStyle(secondary)
            }
            if !card.fields.isEmpty {
                LazyVGrid(columns: columns(width > 430 ? 2 : 1), spacing: 12) {
                    ForEach(card.fields.indices, id: \.self) { i in
                        let field = card.fields[i]
                        VStack(alignment: .leading, spacing: 4) {
                            Text(verbatim: field.title).fontWeight(.medium)
                            MemberControl(item: field, activate: activate).frame(maxWidth: .infinity, minHeight: 28)
                        }
                    }
                }.padding(.vertical, 4)
            }
            if !card.metrics.isEmpty {
                LazyVGrid(columns: columns(width > 630 ? 4 : 2), spacing: 12) {
                    ForEach(card.metrics.indices, id: \.self) { i in
                        let metric = card.metrics[i]
                        VStack(alignment: .leading, spacing: 5) {
                            Text(verbatim: metric.title).foregroundStyle(secondary)
                            Text(verbatim: metric.value).font(.system(size: 17, weight: .semibold))
                        }
                    }
                }.padding(14).background(.quaternary, in: .rect(cornerRadius: 10))
            }
            ForEach(card.rows.indices, id: \.self) { i in
                let row = card.rows[i]
                if i > 0 { Divider() }
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        if let verdict = row.verdict {
                            Text(verbatim: verdict).font(.system(size: 17, weight: .semibold))
                        } else { Text(verbatim: row.title) }
                        Spacer(minLength: 0)
                        Text(verbatim: row.value).multilineTextAlignment(.trailing)
                            .font(.system(size: row.verdict == nil ? 13 : 24, weight: .semibold))
                            .layoutPriority(row.verdict == nil ? 0 : 1)
                    }
                    if row.verdict != nil { Text(verbatim: row.title).foregroundStyle(secondary) }
                    if let sub = row.sub, !sub.isEmpty {
                        Text(verbatim: sub).foregroundStyle(row.warn == true && row.verdict == nil && contrast != .increased
                            ? Color(nsColor: .systemOrange) : secondary)
                    }
                }
            }
            if let hint = card.hint, !hint.isEmpty { Text(verbatim: hint).foregroundStyle(secondary) }
            if !card.buttons.isEmpty {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 10) { actions(card.buttons) }.fixedSize()
                    VStack(alignment: .leading, spacing: 8) { actions(card.buttons) }
                }.padding(.vertical, 4)
            }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            ForEach(sections.indices, id: \.self) { i in
                if i > 0 { Divider() }
                section(sections[i], width: width)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.leading, 6).padding(.trailing, 14).padding(.vertical, 8)
        // Measure wrapped text at the reader width when AppKit asks for the document height.
        .frame(idealWidth: width, alignment: .topLeading)
        .font(.system(size: 13)).monospacedDigit()
        .textSelection(.enabled)
        .transaction { if reduce { $0.disablesAnimations = true } }
    }
}
