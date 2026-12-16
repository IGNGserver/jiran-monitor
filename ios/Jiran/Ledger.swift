import SwiftUI

struct LedgerDraft: Identifiable {
    let source: Value
    let id: String
    var provider: String
    var plan: String
    var currency: String
    var amount: String
    var interval: String
    var count: Int
    var renew: Bool
    var start: String
    var next: String
    var end: String
    var note: String
    var email: String
    var payments: [Payment]
    var prepaid: Bool { source["kind"].text == "topup" }

    struct Payment: Identifiable {
        let id: String
        var date: String
        var amount: String

        init(_ value: Value) {
            id = value.id.isEmpty ? UUID().uuidString : value.id
            date = value["date"].text
            amount = String(value["amountMinor"].count ?? 0)
        }

        func value() throws -> Value {
            let minor = try LedgerDraft.minor(amount)
            return .map(["id":.string(id),"date":try LedgerDraft.date(date),"amountMinor":minor])
        }
    }

    init(_ value: Value) {
        source = value
        id = value.id.isEmpty ? UUID().uuidString : value.id
        provider = value["provider"].text
        plan = value["planName"].text
        currency = value["currency"].text.isEmpty ? "USD" : value["currency"].text
        amount = String(value["amountMinor"].count ?? 0)
        interval = value["interval"].text == "year" ? "year" : "month"
        count = Int(value["intervalCount"].count ?? 1)
        renew = value["autoRenew"] != .flag(false)
        start = value["startDate"].text
        next = value["nextRenewalOverride"].text
        end = value["endDate"].text
        note = value["note"].text
        email = value["binding"]["accountEmail"].text
        payments = value["topUps"].rows.map(Payment.init)
    }

    static func minor(_ text: String) throws -> Value {
        guard let n = Int64(text), (0...9_007_199_254_740_991).contains(n) else { throw Failure.invalid }
        return .number(Decimal(n))
    }

    static func date(_ text: String, optional: Bool = false) throws -> Value {
        if optional && text.isEmpty { return .null }
        let clock = FleetClock("UTC")
        guard let date = ISO8601DateFormatter().date(from:text+"T00:00:00Z"),
              clock.day(date) == text else { throw Failure.invalid }
        return .string(text)
    }

    func value() throws -> Value {
        let name = provider.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !name.isEmpty else { throw Failure.invalid }
        var result = source
        result["id"] = .string(id)
        result["provider"] = .string(name)
        result["planName"] = .string(plan)
        result["note"] = .string(note)
        result["currency"] = .string(currency)
        result["binding"]["accountEmail"] = .string(email)
        if prepaid {
            guard !payments.isEmpty else { throw Failure.invalid }
            result["topUps"] = .list(try payments.map { try $0.value() })
        } else {
            result["kind"] = .string("subscription")
            result["amountMinor"] = try Self.minor(amount)
            result["startDate"] = try Self.date(start)
            result["endDate"] = try Self.date(end,optional:true)
            result["nextRenewalOverride"] = try Self.date(next,optional:true)
            result["interval"] = .string(interval)
            result["intervalCount"] = .number(Decimal(count))
            result["autoRenew"] = .flag(renew)
        }
        return result
    }
}

struct SubscriptionEditor: View {
    let source: Value
    let done: () async -> Void
    @Environment(\.dismiss) var dismiss
    @Environment(Workspace.self) var app
    @State private var rows: [LedgerDraft]
    @State private var error = ""
    @State private var busy = false

    init(source: Value, done: @escaping () async -> Void) {
        self.source = source
        self.done = done
        _rows = State(initialValue: source["subscriptions"].rows.map(LedgerDraft.init))
    }

    var body: some View {
        NavigationStack {
            Form {
                ForEach($rows) { $row in
                    Section(row.provider.isEmpty ? tr("Add") : row.provider) {
                        LedgerFields(row:$row, today:app.clock.day(app.now))
                        Button(tr("Remove"),role:.destructive) {
                            let id = row.id
                            rows.removeAll { $0.id == id }
                        }
                    }
                }
                Button(tr("Add subscription")) {
                    rows.append(LedgerDraft(.map(["startDate":.string(app.clock.day(app.now))])))
                }
                Button(tr("Add prepaid account")) {
                    let payment = Value.map(["date":.string(app.clock.day(app.now))])
                    rows.append(LedgerDraft(.map(["kind":.string("topup"),"topUps":.list([payment])])))
                }
            }
            .navigationTitle(tr("subscriptions"))
            .safeAreaInset(edge:.bottom) {
                if !error.isEmpty { Text(error).foregroundStyle(.red).padding().background(.background) }
            }
            .toolbar {
                ToolbarItem(placement:.cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement:.confirmationAction) { Button(tr("Save")) { Task { await save() } } }
            }
        }.disabled(busy).interactiveDismissDisabled(busy)
    }

    func save() async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let values = try rows.map { try $0.value() }
            let body = Value.map(["subscriptions":.list(values),"baseUpdatedAt":source["updatedAt"]])
            _ = try await hub.call("subscriptions","PUT",body)
            await done()
            dismiss()
        } catch Failure.invalid { error = tr("Check provider, dates and amounts") }
        catch { self.error = error.localizedDescription }
    }
}

private struct LedgerFields: View {
    @Binding var row: LedgerDraft
    let today: String

    var body: some View {
        TextField(tr("Provider"),text:$row.provider).textInputAutocapitalization(.never)
        TextField(tr("Plan"),text:$row.plan)
        TextField(tr("Account email"),text:$row.email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
        Picker(tr("Currency"),selection:$row.currency) {
            ForEach(["USD","CNY","TWD","HKD"],id:\.self) { Text($0).tag($0) }
        }
        Text(tr("Date format")).font(.caption).foregroundStyle(.secondary)
        if row.prepaid {
            ForEach($row.payments) { $payment in
                TextField(tr("Date"),text:$payment.date)
                TextField(tr("Amount minor"),text:$payment.amount).keyboardType(.numberPad)
                Button(tr("Remove payment"),role:.destructive) {
                    let id = payment.id
                    row.payments.removeAll { $0.id == id }
                }.disabled(row.payments.count == 1)
            }
            Button(tr("Add payment")) { row.payments.append(.init(.map(["date":.string(today)]))) }
        } else {
            TextField(tr("Amount minor"),text:$row.amount).keyboardType(.numberPad)
            Picker(tr("Interval"),selection:$row.interval) {
                Text(tr("Per month")).tag("month")
                Text(tr("year")).tag("year")
            }
            Stepper(tr("Interval count")+" \(row.count)",value:$row.count,in:1...24)
            Toggle(tr("Auto renew"),isOn:$row.renew)
            TextField(tr("From"),text:$row.start)
            TextField(tr("Next renewal"),text:$row.next)
            TextField(tr("To"),text:$row.end)
        }
        TextField(tr("Note"),text:$row.note,axis:.vertical)
    }
}
