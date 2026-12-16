import SwiftUI

enum Classic {
    static let accents = ["system","blue","green","purple","teal","orange","rose"]
    static func color(_ name: String, dark: Bool) -> Color {
        let light = [0x0F6CBD,0x0F6CBD,0x107C10,0x7160E8,0x007C83,0xBC4B00,0xC23978]
        let night = [0x479EF5,0x479EF5,0x54B054,0xA79CF1,0x38C2C8,0xF99F75,0xF58FBA]
        return Color(rgb:(dark ? night : light)[accents.firstIndex(of:name) ?? 0])
    }
}
extension Color {
    init(rgb: Int) {
        self.init(red:Double(rgb>>16 & 255)/255,green:Double(rgb>>8 & 255)/255,blue:Double(rgb & 255)/255)
    }
}
