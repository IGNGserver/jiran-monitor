import SwiftUI

struct Tool: View {
    let id: String
    init(_ id: String) { self.id = id }
    static let branding: [String:[String:String]] = {
        guard let url = Bundle.main.url(forResource:"Branding",withExtension:"json"),
              let data = try? Data(contentsOf:url) else { return [:] }
        return (try? JSONDecoder().decode([String:[String:String]].self,from:data)) ?? [:]
    }()
    static func name(_ id: String) -> String { branding[id]?["label"] ?? DisplayFormat.providerName(id) }
    var body: some View {
        HStack {
            if Self.branding[id] != nil {
                Image("client-"+id).resizable().scaledToFit().frame(width:22,height:22).accessibilityHidden(true)
            }
            Text(Self.name(id))
        }
    }
}
