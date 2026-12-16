import SwiftUI

struct Settings: View {
    @Environment(Workspace.self) var app
    @Environment(\.dismiss) var dismiss
    @AppStorage("appearance") var appearance="system"
    @AppStorage("accent") var accent="system"
    @AppStorage("currency") var currency="USD"
    @AppStorage("motion") var motion="system"
    @AppStorage("haptics") var haptics="standard"
    @AppStorage("minutes") var minutes=30
    @AppStorage("hideCost") var hideCost=false
    @State var address=""
    @State var secret=""
    @State var allowHTTP=false
    @State var error=""
    @State var busy=false
    var connected:Bool { app.hub != nil }
    var body: some View {
        Form {
            Section(tr("Hub connection")) {
                if let connection = app.hub?.connection {
                    Text(connection.base.absoluteString).textSelection(.enabled)
                    if connection.legacy { Text(tr("Legacy credential")).font(.caption) }
                } else {
                    TextField(tr("Hub URL"),text:$address).textInputAutocapitalization(.never).keyboardType(.URL).accessibilityIdentifier("hub.address")
                    SecureField(tr("Owner secret"),text:$secret).accessibilityIdentifier("hub.secret")
                    Toggle(tr("Allow local HTTP"),isOn:$allowHTTP)
                }
                if !error.isEmpty{Text(error).foregroundStyle(.red)}
                Button(connected ? tr("Sign out") : tr("Connect")){Task{await connect()}}.disabled(busy).accessibilityIdentifier("hub.connect")
            }
            if connected {
                Section(tr("Appearance")) {
                    Picker(tr("Theme"),selection:$appearance){Text(tr("System")).tag("system");Text(tr("Light")).tag("light");Text(tr("Dark")).tag("dark")}.pickerStyle(.segmented)
                    Picker(tr("Accent"),selection:$accent){ForEach(Classic.accents,id:\.self){Text(tr($0)).tag($0)}}
                    Picker(tr("Currency"),selection:$currency){ForEach(["USD","CNY","TWD","HKD"],id:\.self){Text($0).tag($0)}}
                    Picker(tr("Motion"),selection:$motion){ForEach(["system","reduced","full"],id:\.self){Text(tr($0)).tag($0)}}
                    Picker(tr("Haptics"),selection:$haptics){ForEach(["off","standard","enhanced"],id:\.self){Text(tr($0)).tag($0)}}
                }
                Section(tr("Widgets")) {
                    Toggle(tr("Hide cost"),isOn:$hideCost)
                    Stepper(value:$minutes,in:15...180,step:15){Text(tr("Refresh")+" \(minutes) min")}
                }
            }
            Section(tr("Updates")) { UpdateCard() }
        }
        .navigationTitle(tr("Settings"))
        .onChange(of: [appearance,accent,currency,String(minutes),String(hideCost)]) { app.publish(force:true) }
    }
    func connect() async {
        guard !busy else { return }
        busy = true
        error = ""
        defer { busy = false }
        do {
            if connected { try await app.replace(nil); return }
            let hub = try await Hub.login(address,secret:secret,http:allowHTTP)
            secret = ""
            try await app.replace(hub)
        } catch { self.error = error.localizedDescription }
    }
}
struct WidgetPreferences: View { var body: some View { Settings() } }
