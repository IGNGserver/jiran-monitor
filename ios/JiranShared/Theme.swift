import SwiftUI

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
