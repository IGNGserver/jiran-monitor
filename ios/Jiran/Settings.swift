import SwiftUI

struct Settings: View {
    @Environment(Workspace.self) var app
    @AppStorage("appearance") var appearance="system"
    @AppStorage("accent") var accent="system"
    @AppStorage("currency") var currency="USD"
    @AppStorage("motion") var motion="system"
    @AppStorage("haptics") var haptics="standard"
    @State var address=""
    @State var secret=""
    @State var allowHTTP=false
    @State var error=""
    @State var busy=false
    var connected:Bool { app.hub != nil }
    @FocusState private var focus: Field?
    private enum Field { case address, secret }

    @Environment(\.dynamicTypeSize) private var type
    @State private var signingOut = false

    var body: some View {
        Group {
            if connected {
                GeometryReader { geometry in
                    if geometry.size.width >= 800 && type < .xxLarge {
                        HStack(alignment: .top, spacing: 20) {
                            Form { connection; management; widgetLink }
                            Form { preferences; updates }
                        }
                        .frame(maxWidth: 1120)
                        .frame(maxWidth: .infinity)
                    } else {
                        Form { connection; management; preferences; widgetLink; updates }
                            .frame(maxWidth: 720)
                            .frame(maxWidth: .infinity)
                    }
                }
            } else {
                Form { signIn; updates }
                    .frame(maxWidth: 680)
                    .frame(maxWidth: .infinity)
            }
        }
        .formStyle(.grouped)
        .scrollDismissesKeyboard(.interactively)
        .background(Color(uiColor: .systemGroupedBackground))
        .navigationTitle(connected ? tr("Settings") : tr("brand.name"))
        .onChange(of: [appearance, accent, currency]) { app.publish(force: true) }
    }

    private var updates: some View {
        Section(tr("Updates")) { UpdateCard() }
    }

    private var connection: some View {
        Section(tr("Hub connection")) {
            if let connection = app.hub?.connection {
                Label {
                    Text(connection.base.absoluteString).textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "network")
                }
                if connection.legacy { Text(tr("Legacy credential")).font(.caption) }
            }
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            Button(role: .destructive) {
                signingOut = true
            } label: {
                Label(tr("Sign out"), systemImage: "rectangle.portrait.and.arrow.right").tint(.red)
            }
            .tint(.red)
            .disabled(busy)
            .accessibilityIdentifier("hub.disconnect")
            .confirmationDialog(tr("Disconnect this device?"), isPresented: $signingOut, titleVisibility: .visible) {
                Button(tr("Sign out"), role: .destructive) { Task { await connect() } }
                    .accessibilityIdentifier("hub.confirmDisconnect")
                Button(tr("Cancel"), role: .cancel) {}
            } message: {
                Text(tr("Disconnect explanation"))
            }
        }
    }

    private var management: some View {
        Section(tr("Hub management")) {
            NavigationLink(value: Route.accounts) {
                Label(tr("accounts"), systemImage: "person.2")
            }.accessibilityIdentifier("settings.accounts")
            NavigationLink(value: Route.subscriptions) {
                Label(tr("subscriptions"), systemImage: "creditcard")
            }.accessibilityIdentifier("settings.subscriptions")
            NavigationLink(value: Route.pricing) {
                Label(tr("pricing"), systemImage: "tag")
            }.accessibilityIdentifier("settings.pricing")
        }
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
            VStack(alignment: .leading, spacing: 10) {
                Image(systemName: "network").font(.largeTitle).foregroundStyle(.tint).accessibilityHidden(true)
                Text(tr("Hub connection")).font(.title2.bold()).foregroundStyle(.primary)
                Text(tr("Connect description")).font(.body)
            }
            .textCase(nil).padding(.bottom)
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
        Section(tr("Appearance")) {
            ChoicePicker(title: tr("Appearance"), selection: $appearance) {
                Text(tr("System")).tag("system")
                Text(tr("Light")).tag("light")
                Text(tr("Dark")).tag("dark")
            }.accessibilityIdentifier("settings.appearance")
            Picker(selection: $accent) {
                ForEach(JiranAccent.allCases, id: \.rawValue) { option in
                    Label {
                        Text(tr(option.rawValue))
                    } icon: {
                        Image(systemName: "circle.fill").foregroundStyle(option.color)
                    }.tag(option.rawValue)
                }
            } label: { Label(tr("Accent"), systemImage: "paintpalette") }
            Picker(selection: $currency) {
                ForEach(["USD", "CNY", "TWD", "HKD"], id: \.self) { Text($0).tag($0) }
            } label: { Label(tr("Currency"), systemImage: "banknote") }
            .accessibilityIdentifier("settings.currency")
        }
        Section(tr("Interaction")) {
            Picker(selection: $motion) {
                ForEach(["system", "reduced", "full"], id: \.self) { Text(tr($0)).tag($0) }
            } label: { Label(tr("Motion"), systemImage: "figure.walk.motion") }
            Picker(selection: $haptics) {
                ForEach(["off", "standard", "enhanced"], id: \.self) { Text(tr($0)).tag($0) }
            } label: { Label(tr("Haptics"), systemImage: "waveform") }
        }
    }

    private var widgetLink: some View {
        Section {
            NavigationLink(value: Route.widgets) {
                Label(tr("Widgets"), systemImage: "square.grid.2x2")
            }.accessibilityIdentifier("settings.widgets")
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
    @Environment(Workspace.self) private var app
    @AppStorage("minutes") private var minutes = 30
    @AppStorage("hideCost") private var hideCost = false

    var body: some View {
        Form {
            Section {
                Toggle(tr("Hide cost"), isOn: $hideCost)
                    .accessibilityIdentifier("widgets.hideCost")
            } footer: {
                Text(tr("Widget privacy"))
            }
            Section {
                Stepper(value: $minutes, in: 15...180, step: 15) {
                    LabeledContent(tr("Refresh"), value: Duration.seconds(minutes * 60).formatted(.units(allowed: [.minutes], width: .wide)))
                }
                .accessibilityIdentifier("widgets.interval")
            } footer: {
                Text(tr("Widget schedule"))
            }
        }
        .formStyle(.grouped)
        .frame(maxWidth: 680)
        .frame(maxWidth: .infinity)
        .background(Color(uiColor: .systemGroupedBackground))
        .navigationTitle(tr("Widgets"))
        .onChange(of: minutes) { app.publish(force: true) }
        .onChange(of: hideCost) { app.publish(force: true) }
    }
}
