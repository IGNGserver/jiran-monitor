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

    var body: some View {
        let selectedGlass: Glass = .regular.interactive(model.interactive)
        let trackTint = colorScheme == .dark
            ? Color.white.opacity(0.10)
            : Color.black.opacity(0.055)
        let trackBorder = colorScheme == .dark
            ? Color.white.opacity(0.14)
            : Color.black.opacity(0.08)

        // Official macOS 26 Liquid Glass segmented control: one GlassEffectContainer
        // hosts the interactive Liquid Glass lens capsule with .glassEffectID morphing
        // inside a subtle recessed capsule track — never stacking glass on glass or
        // painting a custom opaque capsule fill.
        GlassEffectContainer(spacing: 4) {
            HStack(spacing: 2) {
                ForEach(Array(model.titles.enumerated()), id: \.offset) { index, title in
                    let isSelected = model.selectedIndex == index
                    Button {
                        onSelect(index)
                    } label: {
                        Text(title)
                            .font(.system(size: model.fontSize, weight: isSelected ? .semibold : .medium))
                            .lineLimit(1)
                            .minimumScaleFactor(0.85)
                            .truncationMode(.tail)
                            .foregroundStyle(isSelected ? Color.primary : Color.secondary)
                            .padding(.horizontal, 8)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .background {
                        if isSelected {
                            Color.clear
                                .glassEffect(selectedGlass, in: Capsule())
                                .glassEffectID("jiran-glass-tab-selection", in: tabNamespace)
                        }
                    }
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }
            }
            .padding(2)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(trackTint, in: Capsule())
            .overlay(Capsule().strokeBorder(trackBorder, lineWidth: 0.5))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .ignoresSafeArea()
        .transaction { transaction in
            if !model.interactive {
                transaction.animation = nil
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(model.accessibilityLabel)
    }
}

@available(macOS 26.0, *)
private final class JiranGlassTabsHostingView<Content: View>: NSHostingView<Content> {
    override var isOpaque: Bool { false }
    override var mouseDownCanMoveWindow: Bool { false }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        true
    }
}

/// Native macOS 26 (Tahoe) Liquid Glass segmented tab bar backed by SwiftUI's
/// official `GlassEffectContainer`, `.glassEffect(.regular.interactive(), in: Capsule())`,
/// and `.glassEffectID` selection morphing.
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
    private var hostingView: JiranGlassTabsHostingView<JiranGlassTabsView>?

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
    public override var mouseDownCanMoveWindow: Bool { false }

    public override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        true
    }

    public override func layout() {
        super.layout()
        hostingView?.frame = bounds
    }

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
            var transaction = Transaction()
            transaction.disablesAnimations = true
            withTransaction(transaction) {
                model.selectedIndex = index
            }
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
            let host = JiranGlassTabsHostingView(rootView: root)
            host.sizingOptions = []
            host.safeAreaRegions = []
            host.wantsLayer = true
            host.layer?.backgroundColor = NSColor.clear.cgColor
            host.frame = bounds
            host.autoresizingMask = [.width, .height]
            addSubview(host)
            hostingView = host
        } else {
            hostingView?.frame = bounds
        }
        return true
    }

    private func activateSegment(_ index: Int) {
        guard index >= 0, index < model.titles.count else { return }
        if index != model.selectedIndex {
            if model.interactive && window != nil {
                withAnimation(.spring(duration: 0.28, bounce: 0.14)) {
                    model.selectedIndex = index
                }
            } else {
                var transaction = Transaction()
                transaction.disablesAnimations = true
                withTransaction(transaction) {
                    model.selectedIndex = index
                }
            }
        }
        if action != nil {
            Task { @MainActor [weak self] in
                guard let self, let action = self.action else { return }
                NSApplication.shared.sendAction(action, to: self.target, from: self)
            }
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
