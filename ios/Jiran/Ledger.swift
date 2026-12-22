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
        private let source: Value
        let id: String
        var date: String
        var amount: String

        init(_ value: Value) {
            source = value
            id = value.id.isEmpty ? UUID().uuidString : value.id
            date = value["date"].text
            amount = String(value["amountMinor"].count ?? 0)
        }

        func value() throws -> Value {
            var payment = source
            payment["id"] = .string(id)
            payment["date"] = try LedgerDraft.date(date)
            payment["amountMinor"] = try LedgerDraft.minor(amount)
            return payment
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

    static let validAmounts: ClosedRange<Int64> = 0...9_007_199_254_740_991

    static func minor(_ text: String) throws -> Value {
        guard let n = Int64(text), validAmounts.contains(n) else { throw Failure.invalid }
        return .number(Decimal(n))
    }

    static func date(_ text: String, optional: Bool = false) throws -> Value {
        if optional && text.isEmpty { return .null }
        guard LedgerDay.parse(text) != nil else { throw Failure.invalid }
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
        self.rows = source["subscriptions"].rows.map(LedgerDraft.init)
    }

    var body: some View {
        EditorForm(title: tr("subscriptions"), busy: busy, error: error, save: save) {
            ForEach($rows) { $row in
                Section(row.provider.isEmpty ? tr("Add") : Tool.name(row.provider)) {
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
        LabeledContent(tr("Provider")) {
            TextField(tr("Provider"), text: $row.provider)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .multilineTextAlignment(.trailing)
        }
        LabeledContent(tr("Plan")) {
            TextField(tr("Plan"), text: $row.plan).multilineTextAlignment(.trailing)
        }
        LabeledContent(tr("Account email")) {
            TextField(tr("Account email"), text: $row.email).keyboardType(.emailAddress)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .multilineTextAlignment(.trailing).privacySensitive()
        }
        Picker(tr("Currency"),selection:$row.currency) {
            ForEach(["USD","CNY","TWD","HKD"],id:\.self) { Text($0).tag($0) }
        }
        if row.prepaid {
            ForEach($row.payments) { $payment in
                LedgerDatePicker(title: "Date", day: $payment.date, today: today)
                LedgerAmountField(minor: $payment.amount, currency: row.currency)
                Button(tr("Remove payment"),role:.destructive) {
                    let id = payment.id
                    row.payments.removeAll { $0.id == id }
                }.disabled(row.payments.count == 1)
            }
            Button(tr("Add payment")) { row.payments.append(.init(.map(["date":.string(today)]))) }
        } else {
            LedgerAmountField(minor: $row.amount, currency: row.currency)
            Picker(tr("Interval"),selection:$row.interval) {
                Text(tr("Per month")).tag("month")
                Text(tr("year")).tag("year")
            }
            Stepper(tr("Interval count")+" \(row.count)",value:$row.count,in:1...24)
            Toggle(tr("Auto renew"),isOn:$row.renew)
            LedgerDatePicker(title: "From", day: $row.start, today: today)
            if row.renew {
                LedgerDatePicker(title: "Renewal override", day: $row.next, today: today, optional: true)
            }
            LedgerDatePicker(title: "Subscription end", day: $row.end, today: today, optional: true)
        }
        LabeledContent(tr("Note")) {
            TextField(tr("Note"), text: $row.note, axis: .vertical).multilineTextAlignment(.trailing)
        }
    }
}

// All ledger currencies in the Hub contract use hundredths. Preserve the
// integer wire value and reject extra precision rather than rounding a payment.
enum LedgerAmount {
    static func display(_ minor: String, locale: Locale) -> String {
        guard let value = Int64(minor), LedgerDraft.validAmounts.contains(value) else { return "" }
        return (Decimal(value) / 100).formatted(
            .number.locale(locale).grouping(.never).precision(.fractionLength(2))
        )
    }

    static func parse(_ text: String, locale: Locale) -> String? {
        let input = text.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: locale.decimalSeparator ?? ".", with: ".")
            .replacingOccurrences(of: ",", with: ".")
        let parts = input.split(separator: ".", omittingEmptySubsequences: false)
        guard !input.isEmpty, parts.count <= 2, input.contains(where: \.isNumber) else { return nil }
        let fraction = parts.count == 2 ? String(parts[1]) : ""
        guard fraction.count <= 2 else { return nil }
        let digits = String(parts[0]) + fraction + String(repeating: "0", count: 2 - fraction.count)
        guard digits.unicodeScalars.allSatisfy(CharacterSet.decimalDigits.contains),
              let amount = Int64(digits.compactMap(\.wholeNumberValue).map(String.init).joined()),
              LedgerDraft.validAmounts.contains(amount) else { return nil }
        return String(amount)
    }
}

private struct LedgerAmountField: View {
    @Binding var minor: String
    let currency: String
    @Environment(\.locale) private var locale
    @State private var entry: String?
    @FocusState private var focused: Bool

    var body: some View {
        let text = Binding(
            get: { entry ?? LedgerAmount.display(minor, locale: locale) },
            set: { value in
                entry = value
                // An invalid entry must block saving, including a cleared field.
                minor = LedgerAmount.parse(value, locale: locale) ?? ""
            }
        )
        VStack(alignment: .leading, spacing: 6) {
            LabeledContent(tr("Amount") + " · " + currency) {
                HStack(spacing: 0) {
                    TextField(LedgerAmount.display("0", locale: locale), text: text)
                        .keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
                        .focused($focused)
                        .accessibilityIdentifier("ledger.amount")
                    if focused && !text.wrappedValue.isEmpty {
                        Button {
                            text.wrappedValue = ""
                            focused = true
                        } label: {
                            Label(tr("Clear amount"), systemImage: "xmark.circle.fill")
                                .labelStyle(.iconOnly).foregroundStyle(.secondary)
                                .frame(minWidth: 44, minHeight: 44)
                        }
                        .buttonStyle(.borderless)
                        .accessibilityIdentifier("ledger.clearAmount")
                    }
                }
            }
            if minor.isEmpty && (!focused || !text.wrappedValue.isEmpty) {
                Label(tr("Check payment"), systemImage: "exclamationmark.circle")
                    .font(.footnote).foregroundStyle(JiranPalette.red)
            }
        }
        .onChange(of: focused) { _, active in
            if !active && !minor.isEmpty { entry = nil }
        }
    }
}

private struct LedgerDatePicker: View {
    let title: String
    @Binding var day: String
    let today: String
    var optional = false

    var body: some View {
        let clock = LedgerDay.clock
        if let date = LedgerDay.parse(day) {
            HStack {
                DatePicker(tr(title), selection: Binding(
                    get: { date },
                    set: { day = clock.day($0) }
                ), displayedComponents: .date)
                .environment(\.calendar, clock.calendar)
                .environment(\.timeZone, clock.calendar.timeZone)
                if optional {
                    Button { day = "" } label: {
                        Label(tr("Clear") + " " + tr(title), systemImage: "xmark.circle")
                            .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(.borderless)
                }
            }
        } else {
            Button { day = today } label: {
                Label(tr(title), systemImage: "plus.circle")
            }
        }
    }
}
