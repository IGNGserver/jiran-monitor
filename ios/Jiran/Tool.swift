import SwiftUI

struct Tool: View {
    let id: String
    let size: CGFloat
    init(_ id: String, size: CGFloat = 22) { self.id = id; self.size = size }
    static let branding: [String:[String:String]] = {
        guard let url = Bundle.main.url(forResource:"Branding",withExtension:"json"),
              let data = try? Data(contentsOf:url) else { return [:] }
        return (try? JSONDecoder().decode([String:[String:String]].self,from:data)) ?? [:]
    }()
    static func name(_ id: String) -> String { branding[id]?["label"] ?? id }
    var body: some View {
        HStack {
            if Self.branding[id] != nil {
                Image("client-"+id).resizable().scaledToFit().frame(width: size, height: size).accessibilityHidden(true)
            }
            Text(Self.name(id))
        }
    }
}
