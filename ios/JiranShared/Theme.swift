import SwiftUI

// Persist the same keys in preferences and widget snapshots. System colors
// resolve in the current appearance and contrast environment.
enum JiranAccent: String, CaseIterable {
    case system, blue, green, purple, teal, orange, rose

    var color: Color {
        switch self {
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
        (Self(rawValue: key) ?? .system).color
    }
}
