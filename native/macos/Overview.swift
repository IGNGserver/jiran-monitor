import AppKit
import SwiftUI

struct Reading: Decodable {
    let name: String
    let value, note, detail, icon, color: String?
    let share: Double?
    let action: Int?
    let meters: [Meter]?
}
struct Meter: Decodable {
    let label, value, tone: String
    let share: Double
    let stale: Bool
}
struct Panel: Decodable {
    let title, link, meta, message: String
    let attention: String?
    let action: Int?
    let rows: [Reading]
    let retry: Reading?
}
struct Day: Decodable, Identifiable {
    let date, tokenText, costText: String
    var id: String { date }
    let tokens, cost: Double?
}
struct Choice: Decodable {
    let label: String
    let titles: [String]
    let selected, action: Int
    var isValid: Bool {
        titles.count == 2 && titles.indices.contains(selected) && (0...Int(Int32.max) - 1).contains(action)
    }
}
struct OverviewPalette: Decodable {
    struct RGB: Decodable {
        let red, green, blue: Double
        var color: Color { Color(.sRGB, red: red, green: green, blue: blue) }
    }
    let ok, caution, critical, good, warn, bad, muted, tokens, cost: RGB
}
struct Overview: Decodable {
    let colors: OverviewPalette
    let hero, notices, stats, filters: [Reading]
    let filterCount: String
    let activity, tools, models, limits, devices: Panel
    let days, heat: [Day]
    let summary, range, details, tokensLabel, costLabel, dateLabel, locale: String
    let weekdays: [String]
    let start: Int
    let window, metric: Choice?
}
struct Presentation: Decodable {
    let x, y, width, height, zoom, gutter: CGFloat
    let model: Overview?
    let membership: [MemberSection]?
    let revision: Int32
    let initialOffset: CGFloat
    let revealMemberResult: Bool
    let activityExpanded, calendarExpanded: Bool
    let dark, reduce: Bool
}
typealias Activate = (Int) -> Void

// One stable instance per reader, even when a new snapshot moves the
// summary to another column. Only transfer these values on handoff.
@Observable final class OverviewDisclosures {
    var activity: Bool
    var calendar: Bool

    init(_ presentation: Presentation) {
        activity = presentation.activityExpanded
        calendar = presentation.calendarExpanded
    }
}

// A single scroll owner moves Charts, AppKit controls and text in one
// document. Updating the root value keeps native focus and disclosure state.
private final class TopClip: NSClipView {
    override var isFlipped: Bool { true }
}
@MainActor private final class Reader: NSScrollView {
    let edge = NSBox()
    init<Content: View>(_ host: NSHostingView<Content>, membership: Bool = false) {
        super.init(frame: .zero)
        identifier = NSUserInterfaceItemIdentifier(membership ? "jiran.membership.scroll" : "jiran.overview.scroll")
        contentView = TopClip()
        // Keep the toolbar and sidebar insets fixed during the AppKit resize,
        // before the renderer can send the next measured content rectangle.
        if #available(macOS 27, *) {
            autoresizingMask = [.width, .height]
        }
        // The floating glass selectors are siblings of the clip view. Clip
        // the whole reader so neither can draw over the fixed toolbar.
        clipsToBounds = true
        // Membership is inset in an existing opaque panel. Only the
        // full-page Overview reader supplies its own document backdrop.
        drawsBackground = !membership
        if !membership { backgroundColor = .underPageBackgroundColor }
        automaticallyAdjustsContentInsets = false
        hasVerticalScroller = true
        autohidesScrollers = true
        host.sizingOptions = [.intrinsicContentSize]
        host.safeAreaRegions = []
        host.translatesAutoresizingMaskIntoConstraints = false
        documentView = host
        NSLayoutConstraint.activate([
            host.topAnchor.constraint(equalTo: contentView.topAnchor),
            host.leadingAnchor.constraint(equalTo: contentView.leadingAnchor),
            host.widthAnchor.constraint(equalTo: contentView.widthAnchor)
        ])
        edge.boxType = .separator
        edge.isHidden = true
        addSubview(edge)
    }
    required init?(coder: NSCoder) { fatalError() }

    // Electron exposes the web area and the toolbar installs an explicit
    // window child list. Publish this scroll area once, letting AppKit and
    // SwiftUI own its changing descendants, including the floating tabs.
    func exposeToAccessibility(_ visible: Bool) {
        guard let window, var children = window.accessibilityChildren(), !children.isEmpty else { return }
        let belongsToReader: (Any) -> Bool = { ($0 as AnyObject) === self }
        guard children.contains(where: belongsToReader) != visible else { return }
        if visible { children.append(self) }
        else { children.removeAll(where: belongsToReader) }
        window.setAccessibilityChildren(children)
        NSAccessibility.post(element: window, notification: .layoutChanged)
    }

    override func reflectScrolledClipView(_ clip: NSClipView) {
        super.reflectScrolledClipView(clip)
        let hidden = clip.bounds.minY <= 0
        if edge.isHidden != hidden { edge.isHidden = hidden }
    }
    override func layout() {
        super.layout()
        edge.frame = NSRect(x: 0, y: isFlipped ? 0 : bounds.height - 1, width: bounds.width, height: 1)
    }
}

@MainActor private var readerKey: UInt8 = 0

// Keep the document and its disclosure state alive behind a temporary
// renderer modal or theme veil. Transfer position only on ownership changes.
@MainActor @_cdecl("JiranOverviewSuspendWithDetails")
public func suspendOverview(_ handle: UnsafeMutableRawPointer, _ activity: UnsafeMutablePointer<Bool>,
                            _ calendar: UnsafeMutablePointer<Bool>) -> Double {
    let view = Unmanaged<NSView>.fromOpaque(handle).takeUnretainedValue()
    guard let reader = objc_getAssociatedObject(view, &readerKey) as? Reader else { return -1 }
    let details = (reader.documentView as? OverviewDocument)?.rootView.disclosures
    activity.pointee = details?.activity ?? false
    calendar.pointee = details?.calendar ?? false
    reader.exposeToAccessibility(false)
    reader.isHidden = true
    return max(0, reader.contentView.bounds.minY)
}

@MainActor @_cdecl("JiranOverviewSync")
public func syncOverview(_ handle: UnsafeMutableRawPointer, _ json: UnsafePointer<CChar>?,
                         _ callback: @convention(c) (Int32, Int32) -> Void) -> Bool {
    let view = Unmanaged<NSView>.fromOpaque(handle).takeUnretainedValue()
    let old = objc_getAssociatedObject(view, &readerKey) as? Reader
    guard let json, let parent = view.window?.contentView,
          let p = try? JSONDecoder().decode(Presentation.self, from: Data(bytes: json, count: strlen(json))),
          (p.model == nil) != (p.membership == nil),
          p.model?.metric?.isValid != false, p.model?.window?.isValid != false,
          p.membership?.allSatisfy(\.valid) != false,
          p.model == nil || NSClassFromString("JiranSegments") != nil else {
        old?.exposeToAccessibility(false)
        old?.removeFromSuperview()
        objc_setAssociatedObject(view, &readerKey, nil, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
        return false
    }
    let revision = p.revision
    let activate: Activate = { if let index = Int32(exactly: $0) { callback(revision, index) } }
    let reader: Reader
    if let model = p.model {
        let host = old?.documentView as? OverviewDocument
        let cards = OverviewCards(model: model, width: p.width - 2 * p.gutter, gutter: p.gutter, reduce: p.reduce,
                                  disclosures: host?.rootView.disclosures ?? OverviewDisclosures(p), activate: activate)
        if let old, let host {
            reader = old
            host.rootView = cards
        } else {
            reader = Reader(OverviewDocument(rootView: cards))
        }
    } else if let sections = p.membership {
        let cards = MembershipDocument(sections: sections, reduce: p.reduce, activate: activate, width: p.width)
        if let old, let host = old.documentView as? NSHostingView<MembershipDocument> {
            reader = old
            host.rootView = cards
        } else {
            reader = Reader(NSHostingView(rootView: cards), membership: true)
        }
    } else { return false }
    if old !== reader {
        old?.exposeToAccessibility(false)
        old?.removeFromSuperview()
    }
    let rect = NSRect(x: p.x, y: p.y, width: p.width, height: p.height)
        .applying(CGAffineTransform(scaleX: p.zoom, y: p.zoom))
    let frame = NSRect(x: rect.minX, y: parent.isFlipped ? rect.minY : parent.bounds.height - rect.maxY,
                       width: rect.width, height: rect.height)
    let contrast = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast
    let light: NSAppearance.Name = contrast ? .accessibilityHighContrastAqua : .aqua
    let dark: NSAppearance.Name = contrast ? .accessibilityHighContrastDarkAqua : .darkAqua
    let appearance = p.dark ? dark : light
    if reader.appearance?.name != appearance { reader.appearance = NSAppearance(named: appearance) }
    if reader.frame != frame { reader.frame = frame }
    if reader.magnification != p.zoom { reader.magnification = p.zoom }
    let entering = reader.isHidden || reader.superview !== parent
    reader.isHidden = false
    if reader.superview !== parent {
        parent.addSubview(reader, positioned: .above, relativeTo: nil)
        objc_setAssociatedObject(view, &readerKey, reader, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    }
    if p.revealMemberResult || (old !== reader && p.initialOffset > 0) {
        reader.layoutSubtreeIfNeeded()
        let clip = reader.contentView
        let y = p.revealMemberResult ? 0 : min(p.initialOffset, max(0, (reader.documentView?.frame.height ?? 0) - clip.bounds.height))
        clip.scroll(to: NSPoint(x: 0, y: y))
        reader.reflectScrolledClipView(clip)
    }
    if entering { reader.exposeToAccessibility(true) }
    return true
}
