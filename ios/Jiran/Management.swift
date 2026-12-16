import SwiftUI
import AuthenticationServices

enum ManagementKind { case accounts, subscriptions, pricing }

struct Management: View {
    let kind: ManagementKind
    var body: some View {
        switch kind {
        case .accounts: Accounts()
        case .subscriptions: Subscriptions()
        case .pricing: Pricing()
        }
    }
}
struct Accounts: View {
    @Environment(Workspace.self) var app
    @State var doc = Value.null
    @State var error = ""
    @State var provider = ""
    @State var editing: Value?
    @State var showForm = false
    var body: some View {
        Surface {
            if !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            if doc == .null { ProgressView() }
            ForEach(doc["accounts"].rows,id:\.id) { account in
                Card {
                    HStack {
                        VStack(alignment:.leading) {
                            Text(account.first("label","name","provider")).font(.headline)
                            Text(Tool.name(account["provider"].text)+" · "+account["status"].text).font(.caption)
                        }
                        Spacer()
                        Toggle("",isOn:Binding(get:{ account["enabled"].yes },set:{ _ in Task { await patch(account,enabled:!account["enabled"].yes) }})).labelsHidden()
                    }
                    let limits = account["limits"]
                    if limits != .null {
                        QuotaRow(provider:limits,compact:true)
                    }
                    HStack {
                        Button(tr("Edit")) { editing = account; showForm = true }
                        Button(tr("Refresh")) { Task { await refresh(account) } }
                        Button(tr("Delete"),role:.destructive) { Task { await remove(account) } }
                    }.buttonStyle(.bordered)
                }
            }
            Button(tr("Add account")) { editing = nil; showForm = true }.buttonStyle(.borderedProminent)
        }
        .navigationTitle(tr("accounts"))
        .sheet(isPresented:$showForm) { AccountForm(existing:editing) { await load() } }
        .task(id:String(app.retry)) { await load() }
    }
    func load() async {
        guard let hub=app.hub else{return}
        do { doc = try await hub.call("accounts") } catch { if !Task.isCancelled { self.error=error.localizedDescription } }
    }
    func patch(_ a:Value,enabled:Bool) async { await mutate("accounts/"+(try! Hub.segment(a["id"].text)),"PATCH",.map(["enabled":.flag(enabled)])) }
    func refresh(_ a:Value) async { await mutate("accounts/"+(try! Hub.segment(a["id"].text))+"/refresh","POST") }
    func remove(_ a:Value) async { await mutate("accounts/"+(try! Hub.segment(a["id"].text)),"DELETE") }
    func mutate(_ path:String,_ method:String,_ body:Value?=nil) async { guard let hub=app.hub else{return}; do { _=try await hub.call(path,method,body); await load(); await app.refresh() } catch { self.error=error.localizedDescription } }
}
struct AccountForm: View {
    let existing: Value?
    let done: () async -> Void
    @Environment(\.dismiss) var dismiss
    @Environment(Workspace.self) var app
    @State var provider=""
    @State var name=""
    @State var label=""
    @State var enabled=true
    @State var fields:[String:String]=[:]
    @State var oauth: Value = .null
    @State var error=""
    var providers: [String] {
        Array(Set(app.stats["capabilities"]["providers"].rows.map(\.text) + ["claude","codex","opencode","cursor","qoder"])).sorted()
    }
    var formFields:[String] {
        switch provider {
        case "claude","codex": ["accessToken","refreshToken"]
        case "opencode","cursor": ["cookie"]
        case "qoder": ["cookie","site"]
        default: ["apiKey"]
        }
    }
    var body: some View {
        NavigationStack {
            Form {
                Picker(tr("Provider"),selection:$provider) { ForEach(providers,id:\.self){Text(Tool.name($0)).tag($0)} }
                TextField(tr("Name"),text:$name); TextField(tr("Label"),text:$label)
                Toggle(tr("Enabled"),isOn:$enabled)
                ForEach(formFields,id:\.self) { k in SecureField(tr(k),text:Binding(get:{fields[k] ?? ""},set:{fields[k]=$0})) }
                if ["codex","antigravity"].contains(provider) {
                    Button(oauth == .null ? tr("Start OAuth") : tr("Restart OAuth")) { Task { await startOAuth() } }
                    if let url=URL(string:oauth["authUrl"].text),oauth != .null { Link(tr("Open authorization"),destination:url); TextField(tr("Callback URL"),text:Binding(get:{fields["redirectUrl"] ?? ""},set:{fields["redirectUrl"]=$0})) }
                }
                if !error.isEmpty { Text(error).foregroundStyle(.red) }
            }.navigationTitle(existing == nil ? tr("Add account") : tr("Edit"))
            .toolbar {
                ToolbarItem(placement:.cancellationAction){Button(tr("Cancel")){dismiss()}}
                ToolbarItem(placement:.confirmationAction){Button(tr("Save")){Task{await save()}}.disabled(provider.isEmpty)}
            }
        }.onAppear {
            if let e=existing { provider=e["provider"].text;name=e["name"].text;label=e["label"].text;enabled=e["enabled"].yes }
            else { provider=providers.first ?? "" }
        }
    }
    func startOAuth() async {
        guard let hub=app.hub else{return}
        do { oauth=try await hub.call("accounts/oauth/start","POST",.map(["provider":.string(provider)])) } catch { self.error=error.localizedDescription }
    }
    func save() async {
        guard let hub=app.hub else{return}
        var body:[String:Value] = ["provider":.string(provider),"name":.string(name),"label":.string(label),"enabled":.flag(enabled)]
        if existing == nil || fields.values.contains(where:{$0.isEmpty == false}) { body["credential"] = .map(fields.mapValues{.string($0)}) }
        do {
            if let e=existing { _=try await hub.call("accounts/"+(try Hub.segment(e["id"].text)),"PATCH",.map(body)) }
            else { _=try await hub.call("accounts","POST",.map(body)) }
            await done(); dismiss()
        } catch { self.error=error.localizedDescription }
    }
}
struct Subscriptions: View {
    @Environment(Workspace.self) var app
    @State var doc = Value.null
    @State var error=""
    @State var editing: Value?
    @State var edit=false
    var body: some View {
        Surface {
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            let rows=doc["subscriptions"].rows
            if rows.isEmpty { Text(tr("No data")) }
            ForEach(rows,id:\.id) { s in
                Card {
                    Text(s.first("planName","provider")).font(.headline)
                    let provider = s["provider"].text
                    let currency = s["currency"].text
                    let providerCurrency = provider + " · " + currency
                    Text(verbatim: providerCurrency)
                    LabeledContent(tr("Monthly"),value:s.monthly.formatted())
                    Text(s.first("startDate","nextRenewalOverride","endDate")).font(.caption)
                }
            }
            Button(tr("Edit ledger")) { editing=doc;edit=true }.buttonStyle(.borderedProminent)
        }.navigationTitle(tr("subscriptions"))
        .sheet(isPresented:$edit) {
            SubscriptionEditor(source: doc, done: { await load() })
        }
        .task(id:String(app.retry)) { await load() }
    }
    func load() async { guard let hub=app.hub else{return}; do{doc=try await hub.call("subscriptions")}catch{self.error=error.localizedDescription} }
}
struct SubscriptionEditor: View {
    let source: Value
    let done: () async -> Void
    @Environment(\.dismiss) var dismiss
    @Environment(Workspace.self) var app
    @State var rows:[Value]=[]
    @State var error=""
    var body: some View {
        NavigationStack {
            Form {
                ForEach(Array(rows.enumerated()),id:\.offset) { i,s in
                    Section(s["provider"].text) {
                        TextField(tr("Plan"),text:Binding(get:{s["planName"].text},set:{rows[i]["planName"] = .string($0)}))
                        TextField(tr("Amount minor"),text:Binding(get:{s["amountMinor"].text},set:{rows[i]["amountMinor"] = .number(Decimal(string:$0) ?? 0)}))
                        TextField(tr("Currency"),text:Binding(get:{s["currency"].text},set:{rows[i]["currency"] = .string($0)}))
                        Button(tr("Remove"),role:.destructive){rows.remove(at:i)}
                    }
                }
                Button(tr("Add")) { rows.append(.map(["id":.string(UUID().uuidString),"provider":.string(""),"kind":.string("subscription"),"amountMinor":.number(0),"currency":.string("USD"),"interval":.string("month"),"intervalCount":.number(1),"startDate":.string(""),"autoRenew":.flag(true)])) }
            }.navigationTitle(tr("subscriptions"))
            .toolbar {
                ToolbarItem(placement:.cancellationAction){Button(tr("Cancel")){dismiss()}}
                ToolbarItem(placement:.confirmationAction){Button(tr("Save")){Task{await save()}}}
            }
        }.onAppear{rows=source["subscriptions"].rows}
    }
    func save() async {
        guard let hub=app.hub else{return}
        do { _=try await hub.call("subscriptions","PUT",.map(["subscriptions":.list(rows),"baseUpdatedAt":.string(source["updatedAt"].text)])); await done();dismiss() }
        catch{self.error=error.localizedDescription}
    }
}
struct Pricing: View {
    @Environment(Workspace.self) var app
    @State var doc=Value.null
    @State var search=""
    @State var error=""
    var body: some View {
        Surface {
            TextField(tr("Search"),text:$search).textFieldStyle(.roundedBorder)
            if !error.isEmpty {Text(error).foregroundStyle(.red)}
            let pricingRows = doc["pricing"].rows.filter { $0["model"].text.localizedCaseInsensitiveContains(search) }
            ForEach(pricingRows,id:\.id) { p in
                Card {
                    Text(p["model"].text).font(.headline)
                    LabeledContent("Input",value:p["inputPricePerMillion"].decimal?.formatted() ?? "—")
                    LabeledContent("Output",value:p["outputPricePerMillion"].decimal?.formatted() ?? "—")
                    HStack { Button(tr("Edit")){};Button(tr("Refresh")){Task{await upstream(p)}}}
                }
            }
            Button(tr("Refresh all")){Task{await all()}}
        }.navigationTitle(tr("pricing"))
        .task(id:String(app.retry)){await load()}
    }
    func load() async{guard let hub=app.hub else{return};do{doc=try await hub.call("pricing")}catch{self.error=error.localizedDescription}}
    func upstream(_ p:Value)async{await post("pricing/"+(try! Hub.segment(p["model"].text))+"/fetch-upstream")}
    func all()async{await post("pricing/fetch-upstream-all")}
    func post(_ path:String)async{guard let hub=app.hub else{return};do{_=try await hub.call(path,"POST");await load()}catch{self.error=error.localizedDescription}}
}
