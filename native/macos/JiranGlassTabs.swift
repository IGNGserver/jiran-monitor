import AppKit
import Combine
import SwiftUI

#if compiler(>=6.2)
@available(macOS 26.0, *)
@MainActor
private final class JiranGlassTabsModel: ObservableObject {
    @Published var titles: [String] = []
    @Published var selectedIndex: Int = 0
    @Published var interactive: Bool = true
    @Published var fontSize: CGFloat = 13
    @Published var accessibilityLabel: String = ""
}

@available(macOS 26.0, *)
private struct JiranGlassTabsView: View {
    @ObservedObject var model: JiranGlassTabsModel
    let onSelect: (Int) -> Void

    var body: some View {
        Picker(model.accessibilityLabel, selection: Binding(
            get: { model.selectedIndex },
            set: { onSelect($0) }
        )) {
            ForEach(model.titles.indices, id: \.self) { index in
                Text(model.titles[index]).tag(index)
            }
        }
        .labelsHidden()
        .pickerStyle(.segmented)
        .font(.system(size: model.fontSize))
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .glassEffect(.regular.interactive(model.interactive), in: Capsule())
        .accessibilityLabel(model.accessibilityLabel)
    }
}

/// macOS 26 supplies the selection indicator and tracking through SwiftUI.
/// On macOS 27 and later the bridge uses NSSegmentedControl with the tabs role.
@available(macOS 26.0, *)
@objc(JiranGlassTabs)
public final class JiranGlassTabs: NSView {
    @objc public weak var target: AnyObject?
    @objc public var action: Selector?

    private let model = JiranGlassTabsModel()
    private var hostingView: NSHostingView<JiranGlassTabsView>?

    public override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        layer?.backgroundColor = NSColor.clear.cgColor
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    public override var isOpaque: Bool { false }
    public override var acceptsFirstResponder: Bool { true }

    @objc(selectedSegment)
    public func selectedSegment() -> Int {
        model.selectedIndex
    }

    @objc(setSelectedSegment:)
    public func setSelectedSegment(_ index: Int) {
        guard index >= 0, index < model.titles.count, index != model.selectedIndex else { return }
        model.selectedIndex = index
    }

    @objc(setInteractive:)
    public func setInteractive(_ interactive: Bool) {
        model.interactive = interactive
    }

    @objc(configure:)
    public func configure(_ payload: String) -> Bool {
        guard let data = payload.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let titles = json["titles"] as? [String],
              !titles.isEmpty else {
            return false
        }

        let selectedRaw = (json["selected"] as? NSNumber)?.intValue ?? 0
        let clampedSelected = max(0, min(titles.count - 1, selectedRaw))
        let interactive = (json["interactive"] as? NSNumber)?.boolValue ?? true
        let fontSize = CGFloat((json["fontSize"] as? NSNumber)?.doubleValue ?? 13.0)
        let label = (json["label"] as? String) ?? ""

        model.titles = titles
        model.selectedIndex = clampedSelected
        model.interactive = interactive
        model.fontSize = max(11, min(16, fontSize))
        model.accessibilityLabel = label

        if hostingView == nil {
            let root = JiranGlassTabsView(model: model) { [weak self] index in
                self?.activateSegment(index)
            }
            let host = NSHostingView(rootView: root)
            host.sizingOptions = []
            host.wantsLayer = true
            host.layer?.backgroundColor = NSColor.clear.cgColor
            host.frame = bounds
            host.autoresizingMask = [.width, .height]
            addSubview(host)
            hostingView = host
        }
        return true
    }

    private func activateSegment(_ index: Int) {
        guard index >= 0, index < model.titles.count else { return }
        setSelectedSegment(index)
        if let action = action {
            NSApplication.shared.sendAction(action, to: target, from: self)
        }
    }

    public override func keyDown(with event: NSEvent) {
        let disallowed: NSEvent.ModifierFlags = [.command, .control, .option, .shift]
        if !event.modifierFlags.intersection(disallowed).isEmpty || (event.keyCode != 123 && event.keyCode != 124) {
            super.keyDown(with: event)
            return
        }
        guard !model.titles.isEmpty else { return }
        var step = event.keyCode == 124 ? 1 : -1
        if userInterfaceLayoutDirection == .rightToLeft { step = -step }
        let next = model.selectedIndex + step
        if next >= 0 && next < model.titles.count {
            activateSegment(next)
        }
    }
}
#endif
