import Foundation
import SwiftUI
import CryptoKit
import Observation

@MainActor @Observable final class Updater {
    struct Release: Codable, Sendable { let tag_name:String; let version:String; let prerelease:Bool; let body:String; let assets:[Asset] }
    struct Asset: Codable, Sendable { let name:String; let size:Int; let browser_download_url:String; let digest:String? }
    struct Feed: Codable, Sendable { let releases:[Release] }
    var release:Release?
    var state=""
    var loading=false
    var channel = UserDefaults.standard.string(forKey: "channel") ?? "stable"
    var current: String { Bundle.main.object(forInfoDictionaryKey:"JiranVersion") as? String ?? "0.0.0" }
    func check(manual:Bool) async {
        if loading{return};loading=true;defer{loading=false}
        do {
            var r=URLRequest(url:URL(string:"https://raw.githubusercontent.com/IGNGserver/jiran-monitor/updates/updates.json")!)
            r.cachePolicy = manual ? .reloadIgnoringLocalCacheData : .useProtocolCachePolicy
            let (data,response)=try await URLSession.shared.data(for:r)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else {throw URLError(.badServerResponse)}
            let feed=try JSONDecoder().decode(Feed.self,from:data)
            let candidates=feed.releases.filter{!$0.prerelease || channel=="preview"}.filter{compare($0.version,current)>0}
            release=candidates.max{compare($0.version,$1.version)<0}
            state=release == nil ? tr("Up to date") : tr("Update available")
        }catch{state=error.localizedDescription}
    }
    func asset(_ r:Release)->Asset? { r.assets.first{$0.name.hasPrefix("Jiran-iOS-") && $0.name.hasSuffix(".ipa")} }
    nonisolated func compare(_ a:String,_ b:String)->Int {
        func p(_ x:String)->[Int]{x.split(separator:"-",maxSplits:1)[0].split(separator:".").map{Int($0) ?? 0}}
        let x=p(a),y=p(b); return x.lexicographicallyPrecedes(y) ? -1 : x==y ? 0 : 1
    }
    func download() async {
        guard let r=release, let a=asset(r), let url=URL(string:a.browser_download_url) else {return}
        do {
            let (data,response)=try await URLSession.shared.data(from:url)
            guard data.count==a.size else{throw URLError(.cannotDecodeContentData)}
            if let digest=a.digest?.replacingOccurrences(of:"sha256:",with:"") {
                guard SHA256.hash(data:data).map({String(format:"%02x",$0)}).joined()==digest else{throw URLError(.cannotDecodeContentData)}
            }
            let file=FileManager.default.temporaryDirectory.appendingPathComponent(a.name)
            try data.write(to:file,options:.atomic)
            state=file.path
        }catch{state=error.localizedDescription}
    }
}
struct UpdateCard: View {
    @Environment(Updater.self) var updater
    var body: some View {
        VStack(alignment:.leading) {
            Picker(tr("Channel"),selection:Binding(get:{updater.channel},set:{updater.channel=$0; UserDefaults.standard.set($0,forKey:"channel")}) ){Text(tr("Stable")).tag("stable");Text(tr("Preview")).tag("preview")}.pickerStyle(.segmented)
            HStack { Text(updater.state.isEmpty ? tr("Not checked") : updater.state); Spacer(); Button(tr("Check")){Task{await updater.check(manual:true)}} }
            if let r=updater.release { Text(r.version); Button(tr("Download")){Task{await updater.download()}} }
            if updater.state.hasSuffix(".ipa") { ShareLink(item:URL(fileURLWithPath:updater.state)) { Label(tr("Share IPA"),systemImage:"square.and.arrow.up") } }
        }
    }
}
