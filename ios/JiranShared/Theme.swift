import SwiftUI

// The app and its widgets use the same contrast for small readings on
// opaque system backgrounds. Increased contrast uses the full label color.
struct ReadingDetailStyle: ShapeStyle {
    func resolve(in environment: EnvironmentValues) -> some ShapeStyle {
        Color.primary.opacity(environment.colorSchemeContrast == .increased ? 1 : 0.72)
    }
}

extension ShapeStyle where Self == ReadingDetailStyle {
    static var readingDetail: Self { Self() }
}

// Use dynamic platform colors so sheets, charts and WidgetKit resolve the
// same roles in light, dark and increased-contrast environments.
enum JiranPalette {
    static func adaptive(_ light: UInt32, _ dark: UInt32, highLight: UInt32? = nil, highDark: UInt32? = nil) -> UIColor {
        UIColor { traits in
            let high = traits.accessibilityContrast == .high
            let rgb = traits.userInterfaceStyle == .dark
                ? (high ? highDark ?? dark : dark)
                : (high ? highLight ?? light : light)
            return UIColor(red: CGFloat(rgb >> 16) / 255, green: CGFloat((rgb >> 8) & 255) / 255,
                           blue: CGFloat(rgb & 255) / 255, alpha: 1)
        }
    }

    static let canvas = Color(uiColor: .systemGroupedBackground)

    // sRGB values resolved from Jiran's macOS 27 chart roles in Aqua and
    // Dark Aqua. Navigation accents can change without recoloring readings.
    static let blue = Color(uiColor: adaptive(0x005DCB, 0x6BB2FF, highLight: 0x003E91, highDark: 0xB5DCFF))
    // In dark sidebars the tint must work as an unselected glyph on a
    // dark surface and as the selected row's fill underneath white text.
    static let sidebar = Color(uiColor: adaptive(0x0061D3, 0x1A73CE, highLight: 0x003E91, highDark: 0x1975D2))
    static let tokens = Color(uiColor: adaptive(0x0076DE, 0x1C9BFB, highLight: 0x004D9F, highDark: 0xA2D0F8))
    static let amber = Color(uiColor: adaptive(0xAD601B, 0xF3A96A, highLight: 0x86400B, highDark: 0xFEC283))
    static let cost = amber
    static let green = Color(uiColor: adaptive(0x23853C, 0x68D486, highLight: 0x10612B, highDark: 0x93DCA5))
    static let critical = Color(uiColor: adaptive(0xD42E32, 0xF95C60, highLight: 0xA60008, highDark: 0xFF9999))
    static let red = Color(uiColor: adaptive(0xBA1018, 0xFF9092, highLight: 0x88020A, highDark: 0xFFABAB))
    static let healthyText = Color(uiColor: adaptive(0x086627, 0x8EDCA5, highLight: 0x06471B, highDark: 0xA1EDBC))
    static let warningText = Color(uiColor: adaptive(0x874511, 0xF4B881, highLight: 0x622E06, highDark: 0xFFD5A5))

    private static let ranks = [
        Color(uiColor: adaptive(0x45A3B0, 0x60C8D4, highLight: 0x006A75, highDark: 0x96F2FB)),
        Color(uiColor: adaptive(0x516BFF, 0x899CFF, highLight: 0x3141C5, highDark: 0xC1CBFF)),
        Color(uiColor: adaptive(0x9260CA, 0xC298F1, highLight: 0x68349B, highDark: 0xE1C6FF)),
        tokens, amber
    ]

    static func rank(_ index: Int) -> Color { ranks[index % ranks.count] }
}

// Use brand blue unless the user chooses another navigation accent.
enum JiranAccent: String, CaseIterable {
    case jiran, system, blue, green, purple, teal, orange, rose

    var color: Color {
        switch self {
        case .jiran: JiranBrand.selection
        case .system: .accentColor
        case .blue: .blue
        case .green: .green
        case .purple: .purple
        case .teal: .teal
        case .orange: .orange
        case .rose: .pink
        }
    }

    static func resolve(_ key: String) -> Color {
        (Self(rawValue: key) ?? .jiran).color
    }
}

// Keep thresholds in sync with limitRemainingTone on desktop.
private func quotaColors(used: Double) -> (meter: Color, text: Color) {
    let remaining = quotaRemaining(used)
    if remaining < 20 { return (JiranPalette.critical, JiranPalette.red) }
    if remaining < 50 { return (JiranPalette.amber, JiranPalette.warningText) }
    return (JiranPalette.green, JiranPalette.healthyText)
}

func quotaTint(used: Double) -> Color { quotaColors(used: used).meter }
func quotaText(used: Double) -> Color { quotaColors(used: used).text }

enum JiranBrand {
    // Shared with the Web and desktop brand foreground. Resolve at draw time
    // so the widget can use its own appearance independently of the app.
    static let selection = Color(uiColor: UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 0x47 / 255.0, green: 0x9E / 255.0, blue: 0xF5 / 255.0, alpha: 1)
        }
        return UIColor(red: 0x0F / 255.0, green: 0x6C / 255.0, blue: 0xBD / 255.0, alpha: 1)
    })
}
