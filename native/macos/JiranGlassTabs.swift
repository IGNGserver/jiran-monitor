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

    @Environment(\.colorScheme) private var colorScheme
    @Namespace private var tabNamespace
    @State private var hoveredIndex: Int? = nil

    var body: some View {
        let barGlass: Glass = .regular.interactive(model.interactive)
        let activeFill = colorScheme == .dark
            ? Color.white.opacity(0.18)
            : Color.white.opacity(0.92)
        let activeStroke = colorScheme == .dark
            ? Color.white.opacity(0.14)
            : Color.black.opacity(0.06)
        let activeShadow = Color.black.opacity(colorScheme == .dark ? 0.28 : 0.10)

        GlassEffectContainer(spacing: 4) {
            HStack(spacing: 2) {
                ForEach(Array(model.titles.enumerated()), id: \.offset) { index, title in
                    let isSelected = model.selectedIndex == index
                    let isHovered = hoveredIndex == index && !isSelected
                    Button {
                        onSelect(index)
                    } label: {
                        Text(title)
                            .font(.system(size: model.fontSize, weight: isSelected ? .semibold : .medium))
                            .lineLimit(1)
                            .truncationMode(.tail)
                            .foregroundStyle(isSelected ? Color.primary : Color.secondary)
                            .padding(.horizontal, 10)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .background {
                        if isSelected {
                            Capsule()
                                .fill(activeFill)
                                .overlay(Capsule().strokeBorder(activeStroke, lineWidth: 0.5))
                                .shadow(color: activeShadow, radius: 2.5, x: 0, y: 1)
                                .matchedGeometryEffect(id: "jiran-glass-tab-pill", in: tabNamespace)
                        } else if isHovered {
                            Capsule()
                                .fill(Color.primary.opacity(0.06))
                        }
                    }
                    .onHover { inside in
                        if inside {
                            hoveredIndex = index
                        } else if hoveredIndex == index {
                            hoveredIndex = nil
                        }
                    }
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }
            }
            .padding(2.5)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .glassEffect(barGlass, in: Capsule())
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(model.accessibilityLabel)
    }
}

/// Native macOS 26 (Tahoe) Liquid Glass segmented tab bar backed by SwiftUI's
/// `GlassEffectContainer`, `.glassEffect(.regular.interactive(), in: Capsule())`,
/// and `matchedGeometryEffect` sliding lens transitions.
///
/// On macOS 27+, AppKit's `NSSegmentedControl.role = .tabs` provides native
/// Liquid Glass tabs directly; `macosGlassNative.js` selects between the two
/// at runtime so both macOS 26 and macOS 27 render their authentic OS controls.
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
        if model.interactive && window != nil {
            withAnimation(.spring(duration: 0.28, bounce: 0.14)) {
                model.selectedIndex = index
            }
        } else {
            model.selectedIndex = index
        }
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
        if index != model.selectedIndex {
            if model.interactive {
                withAnimation(.spring(duration: 0.28, bounce: 0.14)) {
                    model.selectedIndex = index
                }
            } else {
                model.selectedIndex = index
            }
        }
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
