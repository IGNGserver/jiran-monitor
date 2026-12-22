import AppKit
import SwiftUI

private struct Placement: Decodable {
    let id: Int32
    let x, y, width, height, top, bottom: CGFloat
}

private enum Kind: String, Decodable { case search, text, secure, number, button, table }
private struct Item: Decodable {
    let id: Int32
    let kind: Kind
    let label: String
    let placeholder, value: String?
    let disabled, primary, focus, reset: Bool?
    let limit: Int?
    let table: WorkspaceTableModel?
}
private struct Report: Decodable {
    let owner: Int32
    let frames: [Placement]
    let items: [Item]?
    let zoom: CGFloat
    let dark: Bool
}

private struct FormAction: View {
    let item: Item
    let perform: () -> Void

    var body: some View {
        Group {
            if item.primary == true {
                Button(item.label, action: perform).buttonStyle(.glassProminent)
            } else {
                Button(item.label, action: perform).buttonStyle(.glass)
            }
        }.buttonBorderShape(.capsule).controlSize(.regular).disabled(item.disabled == true)
    }
}

// Keep the same AppKit editor across search results and fractional scroll reports.
// In particular, never set stringValue while the input method owns marked text.
@MainActor private final class WorkspaceSlot: NSView, NSTextFieldDelegate {
    override var isFlipped: Bool { true }
    let kind: Kind
    let send: (String, String) -> Void
    let control: NSView
    private var previous = ""
    private var lastSent = ""
    private var limit = 0
    private var needsFocus = false

    init(_ item: Item, send: @escaping (String, String) -> Void) {
        self.send = send
        kind = item.kind
        switch kind {
        case .search: control = NSSearchField()
        case .secure: control = NSSecureTextField()
        case .text, .number: control = NSTextField()
        case .button: control = NSHostingView(rootView: FormAction(item: item) { send("click", "") })
        case .table: control = WorkspaceTable(send: send)
        }
        super.init(frame: .zero)
        clipsToBounds = true
        addSubview(control)
        if let field = control as? NSTextField {
            field.delegate = self
            field.usesSingleLineMode = true
            field.isEditable = true
            field.target = self
            field.action = #selector(submitted)
            if kind != .search { field.bezelStyle = .roundedBezel }
            if kind == .number {
                field.alignment = .right
                let format = NumberFormatter()
                format.numberStyle = .none
                format.allowsFloats = false
                format.isPartialStringValidationEnabled = true
                field.formatter = format
            }
        }
    }
    required init?(coder: NSCoder) { fatalError() }

    // NSView siblings do not share a responder chain with Chromium.
    private var forwarding = false
    override func hitTest(_ point: NSPoint) -> NSView? {
        forwarding ? nil : super.hitTest(point)
    }
    override func scrollWheel(with event: NSEvent) {
        guard !forwarding, let parent = superview else { return }
        forwarding = true
        defer { forwarding = false }
        let point = parent.superview?.convert(event.locationInWindow, from: nil) ?? event.locationInWindow
        parent.hitTest(point)?.scrollWheel(with: event)
    }

    func update(_ item: Item) {
        control.setAccessibilityLabel(item.label)
        if let field = control as? NSTextField {
            limit = max(0, item.limit ?? 0)
            field.placeholderString = item.placeholder
            field.isEnabled = item.disabled != true
            needsFocus = item.focus == true
            if item.reset == true || (field.currentEditor() == nil && kind != .secure && field.stringValue != item.value) {
                field.stringValue = item.value ?? ""
                lastSent = field.stringValue
            }
        } else if let table = control as? WorkspaceTable, let model = item.table {
            table.update(model, label: item.label)
        } else if let host = control as? NSHostingView<FormAction> {
            host.rootView = FormAction(item: item) { [send] in send("click", "") }
        }
    }

    func place(_ p: Placement, in parent: NSView, zoom: CGFloat) {
        let h = p.bottom - p.top
        let target = NSRect(x: p.x * zoom, y: parent.isFlipped ? p.top * zoom : parent.bounds.height - p.bottom * zoom,
                            width: p.width * zoom, height: h * zoom)
        if frame != target { frame = target }
        let visible = NSRect(x: 0, y: p.top - p.y, width: p.width, height: h)
        if bounds != visible { bounds = visible }
        clipsToBounds = kind == .table || h < p.height - 0.001
        let height = control is NSTextField ? min(p.height, control.intrinsicContentSize.height) : p.height
        let position = NSRect(x: 0, y: (p.height - height) / 2, width: p.width, height: height)
        if control.frame != position { control.frame = position }
        if superview !== parent { parent.addSubview(self, positioned: .above, relativeTo: nil) }
        if needsFocus { needsFocus = false; window?.makeFirstResponder(control) }
    }

    func controlTextDidBeginEditing(_ obj: Notification) {
        previous = (control as? NSTextField)?.stringValue ?? ""
        send("focus", "")
    }

    private func publish() {
        guard let field = control as? NSTextField,
              (field.currentEditor() as? NSTextView)?.hasMarkedText() != true else { return }
        var value = field.stringValue
        if limit > 0 && value.utf16.count > limit {
            var remaining = limit
            value = String(value.prefix { character in
                remaining -= character.utf16.count
                return remaining >= 0
            })
            field.stringValue = value
        }
        if value != lastSent { lastSent = value; send("input", value) }
    }
    func controlTextDidChange(_ obj: Notification) { publish() }
    @objc func submitted() { publish(); commit() }
    private func commit() {
        if previous != lastSent && (kind == .text || kind == .number) {
            previous = lastSent
            send("change", "")
        }
    }
    func controlTextDidEndEditing(_ obj: Notification) {
        publish()
        commit()
        send("blur", "")
    }
}

@MainActor private var workspaceKey: UInt8 = 0
@MainActor private final class Workspace {
    var slots = [Int32: WorkspaceSlot]()
    func remove(except keep: Set<Int32>) {
        for (id, slot) in slots where !keep.contains(id) {
            if let window = slot.window, var children = window.accessibilityChildren() {
                children.removeAll { ($0 as AnyObject) === slot.control }
                window.setAccessibilityChildren(children)
            }
            slot.removeFromSuperview()
            slots.removeValue(forKey: id)
        }
    }
}

@MainActor @_cdecl("JiranWorkspaceSync")
public func syncWorkspace(_ handle: UnsafeMutableRawPointer, _ json: UnsafePointer<CChar>?,
                          _ callback: @convention(c) (Int32, Int32, UnsafePointer<CChar>, UnsafePointer<CChar>) -> Void) -> Bool {
    let view = Unmanaged<NSView>.fromOpaque(handle).takeUnretainedValue()
    let workspace = objc_getAssociatedObject(view, &workspaceKey) as? Workspace ?? Workspace()
    guard let json, let parent = view.window?.contentView,
          let report = try? JSONDecoder().decode(Report.self, from: Data(bytes: json, count: strlen(json))) else {
        workspace.remove(except: [])
        objc_setAssociatedObject(view, &workspaceKey, nil, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
        return false
    }
    objc_setAssociatedObject(view, &workspaceKey, workspace, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    if let items = report.items, items.count != report.frames.count { return false }
    let owner = report.owner
    let contrast = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast
    let dark: NSAppearance.Name = contrast ? .accessibilityHighContrastDarkAqua : .darkAqua
    let light: NSAppearance.Name = contrast ? .accessibilityHighContrastAqua : .aqua
    let name = report.dark ? dark : light
    workspace.remove(except: Set(report.frames.map(\.id)))
    for (index, p) in report.frames.enumerated() {
        let id = p.id
        if let item = report.items?[index] {
            if item.kind == .table && item.table?.valid != true { return false }
            let slot = workspace.slots[id] ?? WorkspaceSlot(item) { type, value in
                type.withCString { t in value.withCString { callback(owner, id, t, $0) } }
            }
            guard item.kind == slot.kind else { return false }
            workspace.slots[id] = slot
            slot.update(item)
        }
        guard let slot = workspace.slots[id] else { return false }
        if slot.appearance?.name != name { slot.appearance = NSAppearance(named: name) }
        slot.place(p, in: parent, zoom: report.zoom)
        if let window = parent.window, var children = window.accessibilityChildren(), !children.isEmpty,
           !children.contains(where: { ($0 as AnyObject) === slot.control }) {
            children.append(slot.control)
            window.setAccessibilityChildren(children)
        }
    }
    return true
}
