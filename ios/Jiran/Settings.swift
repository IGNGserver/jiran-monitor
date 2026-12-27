import SwiftUI

struct Settings: View {
    @Environment(Workspace.self) var app
    @AppStorage("appearance") var appearance="system"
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
    @FocusState private var focus: Field?
    private enum Field { case address, secret }

    var body: some View {
        Form {
            if connected {
                preferences
            } else {
                signIn
            }
            Section(tr("Updates")) { UpdateCard() }
        }
        .formStyle(.grouped)
        .scrollDismissesKeyboard(.interactively)
        .frame(maxWidth: 680)
        .frame(maxWidth: .infinity)
        .background(Color(uiColor: .systemGroupedBackground))
        .navigationTitle(connected ? tr("Settings") : tr("brand.name"))
        .onChange(of: [appearance,currency,String(minutes),String(hideCost)]) { app.publish(force:true) }
    }

    @ViewBuilder private var signIn: some View {
        Section {
            TextField(tr("Hub URL"), text: $address)
                .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                .focused($focus, equals: .address).submitLabel(.next)
                .onSubmit { focus = .secret }
                .accessibilityIdentifier("hub.address")
            SecureField(tr("Owner secret"), text: $secret)
                .focused($focus, equals: .secret).submitLabel(.go)
                .onSubmit { Task { await connect() } }
                .accessibilityIdentifier("hub.secret")
            Toggle(tr("Allow local HTTP"), isOn: $allowHTTP)
                .accessibilityIdentifier("hub.http")
        } header: {
            VStack(alignment: .leading, spacing: 6) {
                Image(systemName: "network").font(.title).foregroundStyle(.tint).accessibilityHidden(true)
                Text(tr("Hub connection")).font(.title3.bold()).foregroundStyle(.primary)
                Text(tr("Connect description")).font(.subheadline)
            }
            .textCase(nil).padding(.bottom, 4)
        } footer: {
            if allowHTTP { Label(tr("HTTP warning"), systemImage: "exclamationmark.triangle") }
        }
        .disabled(busy)

        Section {
            if !error.isEmpty || !app.banner.isEmpty {
                Label(error.isEmpty ? app.banner : error, systemImage: "exclamationmark.triangle")
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("hub.error")
            }
            Button {
                focus = nil
                Task { await connect() }
            } label: {
                HStack {
                    if busy { ProgressView() }
                    Text(tr(busy ? "Connecting" : "Connect")).font(.headline)
                }.frame(maxWidth: .infinity)
            }
            .controlSize(.large).primaryAction().disabled(busy)
            .accessibilityIdentifier("hub.connect")
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets())
    }

    @ViewBuilder private var preferences: some View {
        Section(tr("Hub connection")) {
            if let connection = app.hub?.connection {
                Text(connection.base.absoluteString).textSelection(.enabled)
                if connection.legacy { Text(tr("Legacy credential")).font(.caption) }
            }
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            Button(tr("Sign out"), role: .destructive) { Task { await connect() } }
                .disabled(busy).accessibilityIdentifier("hub.disconnect")
        }
        Section(tr("Appearance")) {
            ChoicePicker(title: tr("Appearance"), selection: $appearance) {
                Text(tr("System")).tag("system")
                Text(tr("Light")).tag("light")
                Text(tr("Dark")).tag("dark")
            }
            Picker(tr("Currency"), selection: $currency) {
                ForEach(["USD","CNY","TWD","HKD"], id: \.self) { Text(DisplayFormat.currencyLabel($0)).tag($0) }
            }
            Picker(tr("Motion"),selection:$motion){ForEach(["system","reduced","full"],id:\.self){Text(tr($0)).tag($0)}}
            Picker(tr("Haptics"),selection:$haptics){ForEach(["off","standard","enhanced"],id:\.self){Text(tr($0)).tag($0)}}
        }
        Section(tr("Widgets")) {
            Toggle(tr("Hide cost"),isOn:$hideCost)
            Stepper(value: $minutes, in: 15...180, step: 15) {
                Text(tr("Refresh interval") + " · " + String(format: tr("Every %lld minutes"), Int64(minutes)))
            }
        }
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
struct WidgetPreferences: View {
    @Environment(Workspace.self) var app
    @AppStorage("minutes") var minutes = 30
    @AppStorage("hideCost") var hideCost = false

    var body: some View {
        Form {
            Section(tr("Widgets")) {
                Toggle(tr("Hide cost"), isOn: $hideCost)
                Stepper(value: $minutes, in: 15...180, step: 15) {
                    Text(tr("Refresh interval") + " · " + String(format: tr("Every %lld minutes"), Int64(minutes)))
                }
            }
        }
        .formStyle(.grouped)
        .frame(maxWidth: 680)
        .frame(maxWidth: .infinity)
        .background(Color(uiColor: .systemGroupedBackground))
        .navigationTitle(tr("Widgets"))
        .onChange(of: [String(minutes), String(hideCost)]) { app.publish(force: true) }
    }
}
