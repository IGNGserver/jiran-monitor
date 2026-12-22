import AppKit

struct WorkspaceTableModel: Decodable, Equatable {
    struct Column: Decodable, Equatable {
        let title: String
        let sort: String?
        let width: Double
        let leading: Bool
    }
    struct Cell: Decodable, Equatable {
        let text: String
        let action, hint, menu: String?
        let checked, disabled, best: Bool?
        let color: [Int]?
    }
    let columns: [Column]
    let rows: [[Cell]]
    var valid: Bool {
        (1...16).contains(columns.count) && rows.count <= 2000 &&
            columns.allSatisfy { (40...640).contains($0.width) } &&
            rows.allSatisfy { $0.count == columns.count }
    }
}

@MainActor final class WorkspaceTable: NSScrollView, NSTableViewDelegate, NSTableViewDataSource, NSMenuDelegate {
    private let table = NSTableView()
    private var model = WorkspaceTableModel(columns: [], rows: [])
    private let send: (String, String) -> Void

    init(send: @escaping (String, String) -> Void) {
        self.send = send
        super.init(frame: .zero)
        table.style = .plain
        table.rowHeight = 30
        table.usesAlternatingRowBackgroundColors = true
        table.columnAutoresizingStyle = .uniformColumnAutoresizingStyle
        table.allowsColumnReordering = false
        table.allowsEmptySelection = true
        table.delegate = self
        table.dataSource = self
        let menu = NSMenu()
        menu.delegate = self
        menu.autoenablesItems = false
        table.menu = menu
        hasHorizontalScroller = true
        hasVerticalScroller = true
        autohidesScrollers = true
        documentView = table
    }
    required init?(coder: NSCoder) { fatalError() }

    override func scrollWheel(with event: NSEvent) {
        let visible = contentView.documentVisibleRect
        let dy = event.scrollingDeltaY
        if abs(dy) > abs(event.scrollingDeltaX) &&
            (dy > 0 ? visible.minY <= 0 : visible.maxY >= table.bounds.maxY - 0.5) {
            superview?.scrollWheel(with: event)
        } else {
            super.scrollWheel(with: event)
        }
    }

    func update(_ next: WorkspaceTableModel, label: String) {
        table.setAccessibilityLabel(label)
        guard next != model else { return }
        let changed = next.columns != model.columns
        model = next
        if changed {
            for column in table.tableColumns { table.removeTableColumn(column) }
            for (index, spec) in next.columns.enumerated() {
                let column = NSTableColumn(identifier: .init(String(index)))
                column.title = spec.title
                column.headerToolTip = spec.title
                column.headerCell.alignment = spec.width < 100 ? .center : spec.leading ? .left : .right
                column.minWidth = min(spec.width, spec.leading ? 180 : 85)
                column.width = spec.width
                table.addTableColumn(column)
                if let sort = spec.sort, sort != "none" {
                    let image = sort == "ascending" ? "chevron.up" : "chevron.down"
                    table.setIndicatorImage(NSImage(systemSymbolName: image, accessibilityDescription: nil), in: column)
                }
            }
        }
        table.reloadData()
    }

    func numberOfRows(in tableView: NSTableView) -> Int { model.rows.count }

    func tableView(_ tableView: NSTableView, didClick column: NSTableColumn) {
        if let index = table.tableColumns.firstIndex(of: column), model.columns[index].sort != nil {
            send("sort", String(index))
        }
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let row = table.clickedRow
        guard model.rows.indices.contains(row) else { return }
        for (column, cell) in model.rows[row].enumerated() {
            guard let title = cell.menu else { continue }
            let item = menu.addItem(withTitle: title, action: #selector(performMenuAction), keyEquivalent: "")
            item.target = self
            item.isEnabled = cell.disabled != true
            item.representedObject = "\(row),\(column)"
        }
    }

    @objc private func performMenuAction(_ sender: NSMenuItem) {
        if let address = sender.representedObject as? String { send("cell", address) }
    }

    @objc private func activate(_ sender: NSButton) {
        let row = table.row(for: sender)
        let column = table.column(for: sender)
        guard row >= 0, column >= 0 else { return }
        send("cell", "\(row),\(column)")
    }

    func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
        guard let column = tableColumn, let index = table.tableColumns.firstIndex(of: column),
              model.rows.indices.contains(row) else { return nil }
        let cell = model.rows[row][index]
        if let action = cell.action {
            let button: NSButton
            if action == "check" {
                button = NSButton(checkboxWithTitle: "", target: self, action: #selector(activate))
                button.state = cell.checked == true ? .on : .off
            } else if action == "remove" || action == "copy" {
                button = NSButton(image: NSImage(systemSymbolName: action == "copy" ? "doc.on.doc" : "xmark.circle", accessibilityDescription: cell.hint) ?? NSImage(),
                                  target: self, action: #selector(activate))
                button.isBordered = false
            } else {
                button = NSButton(title: cell.text, target: self, action: #selector(activate))
                button.isBordered = false
                button.alignment = .left
                button.contentTintColor = .linkColor
                button.lineBreakMode = .byTruncatingTail
                if let rgb = cell.color, rgb.count == 3 {
                    let color = NSColor(srgbRed: CGFloat(rgb[0]) / 255, green: CGFloat(rgb[1]) / 255,
                                        blue: CGFloat(rgb[2]) / 255, alpha: 1)
                    let config = NSImage.SymbolConfiguration(paletteColors: [color])
                    button.image = NSImage(systemSymbolName: "circle.fill", accessibilityDescription: nil)?.withSymbolConfiguration(config)
                    button.imagePosition = .imageLeading
                }
            }
            button.toolTip = cell.hint ?? cell.text
            button.setAccessibilityLabel(cell.hint ?? cell.text)
            button.isEnabled = cell.disabled != true
            return button
        }
        let key = NSUserInterfaceItemIdentifier("metric")
        let view = tableView.makeView(withIdentifier: key, owner: self) as? NSTableCellView ?? NSTableCellView()
        if view.textField == nil {
            view.identifier = key
            let label = NSTextField(labelWithString: "")
            label.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(label)
            view.textField = label
            NSLayoutConstraint.activate([
                label.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                label.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                label.centerYAnchor.constraint(equalTo: view.centerYAnchor)
            ])
        }
        guard let field = view.textField else { return nil }
        field.stringValue = cell.text
        field.lineBreakMode = .byTruncatingTail
        field.toolTip = cell.text
        field.alignment = model.columns[index].leading ? .left : .right
        field.font = .monospacedDigitSystemFont(ofSize: NSFont.systemFontSize, weight: cell.best == true ? .semibold : .regular)
        return view
    }
}
