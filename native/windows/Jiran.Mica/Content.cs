using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Shapes;
using Microsoft.UI.Xaml.Input;
using System.Text.Json.Nodes;

namespace Jiran.Mica;

public sealed partial class Workspace
{
    private Border Panel(UIElement child) => new() {
        Style = (Style)Application.Current.Resources["Card"], Child = child
    };

    // Virtualized list items can be unloaded or reordered between frames.
    // Remember expansion by device, period and tool, never by list position.
    private readonly HashSet<string> expandedTools = new();

    private FrameworkElement Row(JsonObject row)
    {
        var copy = Stack(3);
        copy.Children.Add(Label(row.Text("title"), "BodyStrong"));
        if (row.Text("note") != "") copy.Children.Add(Label(row.Text("note"), "Caption"));
        var end = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        if (row["color"] != null) end.Children.Add(new Ellipse { Width = 10, Height = 10, Fill = SeriesBrush(row.Int("color")) });
        if (row.Text("value") != "") end.Children.Add(Label(row.Text("value")));
        if (row["menu"] != null)
        {
            var menu = new MenuFlyout();
            foreach (var action in row.Rows("menu"))
            {
                var item = new MenuFlyoutItem { Text = action.Text("title"), RequestedTheme = EffectiveTheme };
                item.Click += (_, _) => Command(action.Text("key"));
                menu.Items.Add(item);
            }
            menu.Opened += (_, _) => tracking++;
            menu.Closed += (_, _) => { tracking--; Replay(); };
            var more = new Button { Content = new SymbolIcon(Symbol.More), Flyout = menu };
            AutomationProperties.SetName(more, row.Text("more"));
            end.Children.Add(more);
        }
        var result = Stack(5);
        result.Padding = new Thickness(0, 5, 0, 5);
        result.Children.Add(Pair(copy, end));
        if (row["percent"] is JsonNode percent)
            result.Children.Add(new ProgressBar { Value = Math.Clamp(percent.GetValue<double>(), 0, 100) });
        if (row.Text("disclosure") is { Length: > 0 } key)
        {
            // A surviving disclosure must not keep an old page alive.
            var models = row.Rows("meters").Select(model => model.DeepClone().AsObject()).ToArray();
            result.Children.Add(Row(models[0]));
            var more = new Expander {
                Header = row.Text("moreModels"), HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Stretch
            };
            AutomationProperties.SetAutomationId(more, "device-models");
            AutomationProperties.SetName(more, row.Text("title") + " · " + row.Text("moreModels"));
            more.Expanding += (_, _) => {
                expandedTools.Add(key);
                if (more.Content != null) return;
                var rest = Stack(6);
                foreach (var model in models.Skip(1)) rest.Children.Add(Row(model));
                more.Content = rest;
            };
            more.Collapsed += (_, _) => expandedTools.Remove(key);
            more.IsExpanded = expandedTools.Contains(key);
            result.Children.Add(more);
        }
        else foreach (var meter in row.Rows("meters")) result.Children.Add(Row(meter));
        if (row.Flag("warning")) result.Children.Add(new InfoBar {
            Severity = InfoBarSeverity.Warning, IsOpen = true, IsClosable = false, Message = row.Text("warningText") });
        return result;
    }

    private static ScrollViewer? Scroller(DependencyObject parent)
    {
        if (parent is ScrollViewer viewer) return viewer;
        for (int i = 0; i < VisualTreeHelper.GetChildrenCount(parent); ++i)
            if (Scroller(VisualTreeHelper.GetChild(parent, i)) is ScrollViewer child) return child;
        return null;
    }

    private FrameworkElement Listing(JsonObject card, ListView? existing, JsonObject? old)
    {
        var rows = card.Rows("rows").ToArray();
        if (rows.Length == 0) return Label(card.Text("empty") is { Length: > 0 } text ? text : page.Text("empty"));
        var interactive = rows.Any(r => r["key"] != null);
        var list = existing ?? new ListView { MaxHeight = 510, HorizontalContentAlignment = HorizontalAlignment.Stretch };
        var before = old.Rows("rows").ToArray();
        if (old.Text("title") != card.Text("title") && existing != null)
            Scroller(existing)?.ChangeView(null, 0, null, true);
        if (existing == null) list.ItemClick += (_, e) => {
            var item = e.ClickedItem as ListViewItem ?? list.ContainerFromItem(e.ClickedItem) as ListViewItem;
            if (item?.Tag is string key) Command(key);
        };
        list.SelectionMode = interactive ? ListViewSelectionMode.Single : ListViewSelectionMode.None;
        list.IsItemClickEnabled = interactive;
        var itemPadding = interactive ? new Thickness(16, 4, 12, 4) : new Thickness(0, 3, 0, 3);
        AutomationProperties.SetName(list, card.Text("title"));
        // Keep the command with its container, including when a sorted row moves.
        var previousItems = list.Items.OfType<ListViewItem>().ToArray();
        var byKey = previousItems.Select((item, index) => (item, index))
            .Where(pair => pair.item.Tag is string).ToLookup(pair => (string)pair.item.Tag);
        ListViewItem? selected = null;
        var used = new HashSet<ListViewItem>();
        for (int i = 0; i < rows.Length; i++)
        {
            var row = rows[i];
            var key = row.Text("key");
            var (item, last) = key.Length > 0 ? byKey[key].FirstOrDefault(pair => !used.Contains(pair.item)) :
                (i < previousItems.Length && previousItems[i] is { Tag: null } unkeyed ? unkeyed : null, i);
            if (item == null)
            {
                item = new ListViewItem {
                    Tag = row["key"]?.ToString(), HorizontalContentAlignment = HorizontalAlignment.Stretch,
                    Padding = itemPadding
                };
                AutomationProperties.SetAutomationId(item, "record");
                last = -1;
            }
            else if (item.Padding != itemPadding)
            {
                item.Padding = itemPadding;
            }
            used.Add(item);
            if (last < 0 || (rows.Length > 40) != (before.Length > 40) || !JsonNode.DeepEquals(before.ElementAtOrDefault(last), row))
            {
                AutomationProperties.SetName(item, string.Join(" ", row.Text("title"), row.Text("note"), row.Text("value")).Trim());
                if (rows.Length > 40)
                {
                    item.MinHeight = 56;
                    if (!deferredRows.TryGetValue(item, out _))
                    {
                        item.Loaded += LoadRow;
                        item.Unloaded += UnloadRow;
                    }
                    // A JsonNode retains its entire parent page. Keep only the row.
                    deferredRows.AddOrUpdate(item, (JsonObject)row.DeepClone());
                    item.Content = item.IsLoaded ? Row(row) : null;
                }
                else
                {
                    if (deferredRows.Remove(item))
                    {
                        item.MinHeight = 0;
                        item.Loaded -= LoadRow;
                        item.Unloaded -= UnloadRow;
                    }
                    item.Content = Row(row);
                }
            }
            if (i >= list.Items.Count || !ReferenceEquals(list.Items[i], item))
            {
                if (last >= 0) list.Items.Remove(item);
                list.Items.Insert(i, item);
            }
            if (row.Flag("selected")) selected = item;
        }
        while (list.Items.Count > rows.Length) list.Items.RemoveAt(list.Items.Count - 1);
        if (!ReferenceEquals(list.SelectedItem, selected)) list.SelectedItem = selected;
        return list;
    }

    private readonly System.Runtime.CompilerServices.ConditionalWeakTable<ListViewItem, JsonObject> deferredRows = new();
    private void LoadRow(object sender, RoutedEventArgs args)
    {
        if (sender is ListViewItem item && deferredRows.TryGetValue(item, out var row))
        {
            item.Content ??= Row(row);
        }
    }

    private void UnloadRow(object sender, RoutedEventArgs args)
    {
        if (sender is ListViewItem item && deferredRows.TryGetValue(item, out _)) item.Content = null;
    }

    private FrameworkElement Toolbar(JsonObject source)
    {
        var items = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        foreach (var field in source.Rows("fields")) items.Children.Add(Field(field, true));
        foreach (var button in source.Rows("buttons")) items.Children.Add(ActionButton(button));
        return new ScrollViewer {
            Content = items, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
            HorizontalScrollMode = ScrollMode.Enabled, VerticalScrollMode = ScrollMode.Disabled,
            VerticalScrollBarVisibility = ScrollBarVisibility.Disabled
        };
    }

    // Keep each region mounted across data frames. Insert/remove only the region
    // whose presence changed (for instance the toolbar above the usage list).
    private static void Arrange(StackPanel parent, params UIElement?[] children)
    {
        int i = 0;
        foreach (var child in children)
        {
            if (child == null) continue;
            if (parent.Children.Contains(child))
            {
                while (!ReferenceEquals(parent.Children[i], child)) parent.Children.RemoveAt(i);
            }
            else parent.Children.Insert(i, child);
            i++;
        }
        while (parent.Children.Count > i) parent.Children.RemoveAt(i);
    }

    private sealed class Region
    {
        public readonly StackPanel Content = new() { Spacing = 10, VerticalAlignment = VerticalAlignment.Top };
        public FrameworkElement? Header, Note, Tools, Plot, Records;
        public FrameworkElement? Shell;
    }

    private readonly Dictionary<int, Region> regions = new();
    private FrameworkElement? Card(int index, JsonObject? old, JsonObject? card, bool reading, int direction,
        Action<FrameworkElement?> snapshot, ref bool layoutChanged, List<FrameworkElement>? addedRegions = null)
    {
        if (card == null)
        {
            if (regions.Remove(index, out var removed) && removed.Shell != null)
            {
                StopHeight(removed.Shell, clearHeight: true);
                layoutChanged = true;
            }
            return null;
        }
        bool created = false;
        if (!regions.TryGetValue(index, out var region))
        {
            regions[index] = region = new Region();
            region.Shell = card["settings"] != null || reading ? region.Content : Panel(region.Content);
            old = null;
            created = true;
        }
        if (JsonNode.DeepEquals(old, card)) return region.Shell;

        if (!created) snapshot(region.Shell);
        layoutChanged = true;
        var name = card.Text("title");
        if (old == null || name != old.Text("title") || old.Text("key") != card.Text("key"))
        {
            region.Header = name == "" ? null : Label(name, "Subtitle");
            if (region.Header != null && card["key"] != null)
            {
                string key = card.Text("key");
                var link = new HyperlinkButton { Content = new SymbolIcon(Symbol.Forward) };
                AutomationProperties.SetName(link, name);
                link.Click += (_, _) => Command(key);
                region.Header = Pair(region.Header, link);
            }
        }
        bool hadNote = region.Note != null;
        if (old == null || old.Text("note") != card.Text("note"))
            region.Note = card.Text("note") == "" ? null : Label(card.Text("note"), "Caption");
        if (!created && !hadNote && region.Note != null) FadeIn(region.Note);
        region.Tools = UpdateToolbar(region.Tools, old, card);
        if (old == null || old.Flag("line") != card.Flag("line") || old.Flag("heat") != card.Flag("heat") ||
            !JsonNode.DeepEquals(old["points"], card["points"]) ||
            !JsonNode.DeepEquals(old["plot"], card["plot"]) || old.Text("empty") != card.Text("empty"))
        {
            bool focused = region.Plot?.FocusState == FocusState.Keyboard;
            region.Plot = card["points"] == null ? null : Plot(card);
            if (focused && region.Plot != null)
            {
                var replacement = region.Plot;
                DispatcherQueue.TryEnqueue(() => { if (replacement.IsLoaded) replacement.Focus(FocusState.Keyboard); });
            }
            if (old != null && region.Plot != null && direction == 0 && index >= 0)
                Enter(region.Plot, scopeDirection);
        }
        if (old == null || !JsonNode.DeepEquals(old["rows"], card["rows"]) ||
            old.Text("empty") != card.Text("empty") || old.Text("title") != name)
        {
            region.Records = card["rows"] != null && (card["points"] == null || card.Rows("rows").Any())
                ? Listing(card, region.Records as ListView, old) : null;
        }
        if (card["settings"] != null)
        {
            var fields = Stack(10);
            foreach (var field in card.Rows("settings")) fields.Children.Add(Panel(Field(field)));
            region.Records = fields;
        }
        Arrange(region.Content, region.Header, region.Note, region.Tools, region.Plot, region.Records);
        if (direction != 0 || (index == -1 && old?.Text("title") != name && route.StartsWith(page.Text("view") + "/")))
            Enter(region.Content, direction);
        if (created && region.Shell != null) addedRegions?.Add(region.Shell);
        return region.Shell;
    }

    private FrameworkElement? UpdateToolbar(FrameworkElement? element, JsonObject? old, JsonObject source)
    {
        if (source["fields"] == null && source["buttons"] == null) return null;
        if (element is not ScrollViewer { Content: StackPanel items } || old == null ||
            !JsonNode.DeepEquals(old["buttons"], source["buttons"])) return Toolbar(source);
        if (JsonNode.DeepEquals(old["fields"], source["fields"])) return element;

        // A metric/range change shouldn't detach the focused picker.
        var fields = source.Rows("fields").ToArray();
        var before = old.Rows("fields").ToArray();
        if (fields.Length != before.Length) return Toolbar(source);
        for (int i = 0; i < fields.Length; i++)
        {
            if (JsonNode.DeepEquals(fields[i], before[i])) continue;
            if (items.Children[i] is not ComboBox box || fields[i].Text("key") != before[i].Text("key") ||
                !JsonNode.DeepEquals(fields[i]["items"], before[i]["items"])) return Toolbar(source);
            var selected = box.Items.OfType<ComboBoxItem>().FirstOrDefault(o => o.Tag as string == fields[i].Text("selected"));
            if (!ReferenceEquals(box.SelectedItem, selected)) box.SelectedItem = selected;
        }
        return element;
    }

    private readonly CollapsibleSlot loadingSlot = new(), toolbarSlot = new();
    private FrameworkElement? toolbar, metrics, loading;
    private readonly List<(TextBlock Title, TextBlock Value, TextBlock Note)> counters = new();
    private void UpdateMetrics(bool reading, bool animate)
    {
        var rows = page.Rows("metrics").ToArray();
        int total = rows.Length;
        if (rows.Length == 0)
        {
            if (metrics != null) StopHeight(metrics, clearHeight: true);
            metrics = null;
            counters.Clear();
            return;
        }
        bool reusing = counters.Count == rows.Length && metrics != null;
        if (!reusing)
        {
            if (metrics != null) StopHeight(metrics, clearHeight: true);
            counters.Clear();
            var grid = new Grid { ColumnSpacing = 12, VerticalAlignment = VerticalAlignment.Top };
            metrics = reading ? grid : Panel(grid);
            metrics.Margin = new Thickness(0, 0, 0, 14);
            grid.SizeChanged += (_, e) =>
            {
                bool narrow = e.NewSize.Width < total * 124;
                int count = narrow ? Math.Min(2, total) : total;
                if (grid.ColumnDefinitions.Count == count) return;
                grid.ColumnDefinitions.Clear();
                grid.RowDefinitions.Clear();
                grid.RowSpacing = 8;
                for (int i = 0; i < count; i++) grid.ColumnDefinitions.Add(new ColumnDefinition());
                for (int i = 0; i < grid.Children.Count; i++)
                {
                    if (i % count == 0) grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                    Grid.SetRow((FrameworkElement)grid.Children[i], i / count);
                    Grid.SetColumn((FrameworkElement)grid.Children[i], i % count);
                }
            };
            foreach (var row in rows)
            {
                var item = Stack(3);
                var title = Label("", "Caption");
                var value = Label("", "Title");
                var note = Label("", "Caption");
                counters.Add((title, value, note));
                Arrange(item, title, value, note);
                Grid.SetColumn(item, grid.ColumnDefinitions.Count);
                grid.ColumnDefinitions.Add(new ColumnDefinition());
                grid.Children.Add(item);
            }
        }
        for (int i = 0; i < rows.Length; i++)
        {
            var (title, value, note) = counters[i];
            var row = rows[i];
            bool wasHidden = note.Visibility == Visibility.Collapsed;
            title.Text = row.Text("title");
            value.Text = row.Text("value");
            note.Text = row.Text("note");
            note.Visibility = VisibilityFor(note.Text.Length > 0);
            if (reusing && animate && wasHidden && note.Visibility == Visibility.Visible) FadeIn(note);
            if (row["tip"] != null) ToolTipService.SetToolTip(value, row.Text("tip"));
            else value.ClearValue(ToolTipService.ToolTipProperty);
        }
    }

    private sealed record PendingSlot(CollapsibleSlot Slot, double From, bool Opening, bool Closing);

    private void StageSlot(CollapsibleSlot slot, FrameworkElement? child, bool animate,
        List<PendingSlot> pendingSlots, ref bool layoutChanged)
    {
        if (child != null)
        {
            child.Margin = new Thickness(0, 0, 0, 14);
            child.VerticalAlignment = VerticalAlignment.Top;
            bool wasClosed = !slot.Open;
            double from = slot.Host.Visibility == Visibility.Visible && slot.Host.ActualHeight > 0
                ? slot.Host.ActualHeight : 0;
            bool changedChild = !ReferenceEquals(slot.Current, child);
            if (wasClosed || changedChild)
            {
                if (heightStates.TryGetValue(slot.Host, out var active) && active.Storyboard != null)
                {
                    from = slot.Host.ActualHeight;
                    StopHeight(slot.Host, clearHeight: true);
                }
                slot.Open = true;
                slot.Host.IsHitTestVisible = true;
                ResetOpacity(slot.Host);
                if (changedChild)
                {
                    slot.Host.Children.Clear();
                    slot.Host.Children.Add(child);
                    slot.Current = child;
                }
                slot.Host.Visibility = Visibility.Visible;
                layoutChanged = true;
                if (animate) pendingSlots.Add(new(slot, from, wasClosed, false));
            }
            return;
        }
        if (!slot.Open && slot.Host.Visibility == Visibility.Collapsed)
        {
            slot.Current = null;
            return;
        }
        slot.Open = false;
        layoutChanged = true;
        if (!animate || !slot.Host.IsLoaded || slot.Host.ActualHeight < 1.5)
        {
            StopHeight(slot.Host, clearHeight: true);
            ResetOpacity(slot.Host);
            slot.Host.Visibility = Visibility.Collapsed;
            slot.Host.IsHitTestVisible = true;
            slot.Host.Children.Clear();
            slot.Current = null;
            return;
        }
        double current = slot.Host.ActualHeight;
        StopHeight(slot.Host, clearHeight: false);
        slot.Host.IsHitTestVisible = false;
        pendingSlots.Add(new(slot, current, false, true));
    }

    private Grid? columns;
    private StackPanel left = null!, right = null!;
    private void Columns(bool overview)
    {
        columns = new Grid { ColumnSpacing = overview ? 12 : 20, Margin = new Thickness(0, 0, 0, 14) };
        left = Stack(12);
        right = Stack(12);
        columns.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(overview ? 3 : 2, GridUnitType.Star) });
        columns.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(overview ? 2 : 3, GridUnitType.Star) });
        Grid.SetColumn(right, 1);
        columns.Children.Add(left);
        columns.Children.Add(right);
        columns.SizeChanged += (sender, _) => { if (ReferenceEquals(sender, columns)) FitColumns(overview); };
    }

    private void FitColumns(bool overview)
    {
        if (columns == null) return;
        bool narrow = columns.ActualWidth < 641;
        if (overview)
        {
            if (columns.RowDefinitions.Count == 0)
            {
                columns.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                columns.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                columns.RowSpacing = 12;
            }
            Grid.SetRow(right, narrow ? 1 : 0);
            Grid.SetColumn(right, narrow ? 0 : 1);
            Grid.SetColumnSpan(left, narrow ? 2 : 1);
            Grid.SetColumnSpan(right, narrow ? 2 : 1);
            return;
        }
        bool detail = page["detail"] != null;
        left.Visibility = VisibilityFor(!detail || !narrow);
        right.Visibility = VisibilityFor(detail);
        Grid.SetColumnSpan(left, !detail ? 2 : 1);
        Grid.SetColumn(right, detail && narrow ? 0 : 1);
        Grid.SetColumnSpan(right, detail && narrow ? 2 : 1);
    }

    private static int Direction(JsonNode? field, string from)
    {
        var values = field.Rows("items").Select(o => o.Text("value")).ToList();
        int a = values.IndexOf(from), b = values.IndexOf(field.Text("selected"));
        return a < 0 || b < 0 ? 0 : Math.Sign(b - a);
    }

    private int scopeDirection;
    private void Repaint(JsonObject previous, bool navigation)
    {
        var view = page.Text("view");
        var reading = view is "usage" or "devices" or "trends";
        bool reset = previous.Count == 0;
        bool animateLayout = ready && !reset && MotionEnabled;
        var snapshots = new List<(FrameworkElement Element, double Height, double Width)>();
        var pendingSlots = new List<PendingSlot>();
        var old = previous.Rows("cards").Where(c => !c.Flag("inPane")).ToArray();
        var cards = page.Rows("cards").Where(c => !c.Flag("inPane")).ToArray();
        if (expandedTools.Count > 0)
            expandedTools.IntersectWith(page["detail"].Rows("rows").Select(row => row.Text("disclosure")));
        var addedRegions = animateLayout && old.Length > 0 ? new List<FrameworkElement>() : null;
        bool layoutChanged = false;

        void Snapshot(FrameworkElement? element)
        {
            if (!animateLayout || element == null || !element.IsLoaded) return;
            double h = element.ActualHeight;
            double w = element.ActualWidth;
            if (h <= 0 || w <= 0) return;
            StopHeight(element, clearHeight: true);
            snapshots.Add((element, h, w));
        }

        if (reset)
        {
            StopHeight(loadingSlot.Host, clearHeight: true);
            StopHeight(toolbarSlot.Host, clearHeight: true);
            ResetOpacity(loadingSlot.Host);
            ResetOpacity(toolbarSlot.Host);
            loadingSlot.Open = toolbarSlot.Open = false;
            loadingSlot.Current = toolbarSlot.Current = null;
            loadingSlot.Host.Children.Clear();
            toolbarSlot.Host.Children.Clear();
            loadingSlot.Host.Visibility = toolbarSlot.Host.Visibility = Visibility.Collapsed;
            loadingSlot.Host.IsHitTestVisible = toolbarSlot.Host.IsHitTestVisible = true;
            if (metrics != null) StopHeight(metrics, clearHeight: true);
            foreach (var region in regions.Values)
                if (region.Shell != null) StopHeight(region.Shell, clearHeight: true);
            Body.Children.Clear();
            columns = null;
            counters.Clear();
            regions.Clear();
            loading = toolbar = metrics = null;
        }

        if (reset) AccountBody.Children.Clear();
        var oldPane = previous.Rows("cards").Where(c => c.Flag("inPane")).ToArray();
        var pane = page.Rows("cards").Where(c => c.Flag("inPane")).ToArray();
        var contents = new List<UIElement?>();
        if (page["paneClose"] is JsonObject close) contents.Add(ActionButton(close));
        // Reserve negative slots below the shared detail region for the inspector.
        for (int i = 0; i < Math.Max(oldPane.Length, pane.Length); i++)
        {
            var region = Card(-2 - i, oldPane.ElementAtOrDefault(i), pane.ElementAtOrDefault(i),
                true, 0, _ => { }, ref layoutChanged);
            if (region != null) contents.Add(region);
        }
        Arrange(AccountBody, contents.ToArray());
        AccountPane.IsPaneOpen = page["paneClose"] != null;
        if (AccountPane.IsPaneOpen && oldPane.Length == 0) AccountScroll.ChangeView(null, 0, null, true);
        if (reset || previous.Text("loading") != page.Text("loading"))
        {
            loading = null;
            if (page["loading"] != null)
            {
                var progress = Stack();
                Arrange(progress, new ProgressBar { IsIndeterminate = true }, Label(page.Text("loading")));
                loading = progress;
            }
        }
        StageSlot(loadingSlot, loading, animateLayout, pendingSlots, ref layoutChanged);

        toolbar = UpdateToolbar(toolbar, previous, page);
        StageSlot(toolbarSlot, toolbar, animateLayout, pendingSlots, ref layoutChanged);

        if (reset || !JsonNode.DeepEquals(previous["metrics"], page["metrics"]))
        {
            if (!reset) Snapshot(metrics);
            UpdateMetrics(reading, animateLayout);
            layoutChanged = true;
        }

        int direction = Direction(page["tabs"], previous["tabs"].Text("selected"));
        scopeDirection = view == "trends"
            ? Direction(page.Rows("fields").FirstOrDefault(f => f.Text("id") == "trendsRange"),
                previous.Rows("fields").FirstOrDefault(f => f.Text("id") == "trendsRange").Text("selected"))
            : Direction(page["periods"], previous["periods"].Text("selected"));
        var body = view == "usage" ? new List<UIElement?> { loadingSlot.Host, metrics, toolbarSlot.Host }
            : new List<UIElement?> { loadingSlot.Host, toolbarSlot.Host, metrics };
        FrameworkElement? At(int i, bool stackedInBody)
        {
            var shell = Card(i, old.ElementAtOrDefault(i), cards[i], reading, direction, Snapshot, ref layoutChanged, addedRegions);
            if (shell != null) shell.Margin = stackedInBody ? new Thickness(0, 0, 0, 14) : new Thickness(0);
            return shell;
        }
        for (int i = cards.Length; i < old.Length; i++)
        {
            if (regions.Remove(i, out var removed) && removed.Shell != null)
            {
                StopHeight(removed.Shell, clearHeight: true);
                layoutChanged = true;
            }
        }
        bool overview = view == "overview";
        if ((overview && cards.Length == 6) || (view is "usage" or "devices" && cards.Length > 0))
        {
            if (columns == null) { Columns(overview); layoutChanged = true; }
            if (overview)
            {
                Arrange(left, At(0, false), At(2, false), At(4, false));
                Arrange(right, At(1, false), At(3, false), At(5, false));
            }
            else
            {
                Arrange(left, At(0, false));
                var detailShell = Card(-1, previous["detail"] as JsonObject, page["detail"] as JsonObject,
                    true, direction, Snapshot, ref layoutChanged);
                if (detailShell != null) detailShell.Margin = new Thickness(0);
                Arrange(right, detailShell);
            }
            FitColumns(overview);
            body.Add(columns);
            if (!overview) for (int i = 1; i < cards.Length; i++) body.Add(At(i, true));
        }
        else
        {
            columns = null;
            if (regions.Remove(-1, out var removedDetail) && removedDetail.Shell != null)
            {
                StopHeight(removedDetail.Shell, clearHeight: true);
                layoutChanged = true;
            }
            for (int i = 0; i < cards.Length; i++) body.Add(At(i, true));
        }
        Body.Spacing = 0;
        Arrange(Body, body.ToArray());

        if (animateLayout && layoutChanged && (snapshots.Count > 0 || pendingSlots.Count > 0 || addedRegions?.Count > 0))
        {
            Body.UpdateLayout();
            foreach (var (element, oldH, oldW) in snapshots)
            {
                if (!element.IsLoaded) continue;
                double newW = element.ActualWidth;
                double newH = element.ActualHeight;
                if (newW <= 0 || newH <= 0 || Math.Abs(newW - oldW) > 0.5) continue;
                if (Math.Abs(newH - oldH) < 1.5) continue;
                StartHeight(element, oldH, newH, newW, durationMs: 200, clearOnComplete: true);
            }
            foreach (var item in pendingSlots)
            {
                var host = item.Slot.Host;
                if (item.Closing)
                {
                    double w = host.ActualWidth;
                    if (w <= 0 || item.From < 1.5)
                    {
                        ResetOpacity(host);
                        host.Visibility = Visibility.Collapsed;
                        host.IsHitTestVisible = true;
                        host.Children.Clear();
                        item.Slot.Current = null;
                        continue;
                    }
                    FadeOpacity(host, 1f, 0f, 160);
                    StartHeight(host, item.From, 0, w, durationMs: 190, clearOnComplete: true, onComplete: () =>
                    {
                        if (item.Slot.Open) return;
                        ResetOpacity(host);
                        host.Visibility = Visibility.Collapsed;
                        host.IsHitTestVisible = true;
                        host.Children.Clear();
                        item.Slot.Current = null;
                    });
                }
                else if (item.Slot.Open && host.IsLoaded)
                {
                    double newW = host.ActualWidth;
                    double newH = host.ActualHeight;
                    if (newW <= 0 || newH < 1.5 || Math.Abs(newH - item.From) < 1.5) continue;
                    if (item.Opening) FadeOpacity(host, 0f, 1f, 180);
                    StartHeight(host, item.From, newH, newW, durationMs: 200, clearOnComplete: true);
                }
            }
            if (addedRegions != null)
            {
                foreach (var shell in addedRegions)
                {
                    if (!shell.IsLoaded || shell.ActualWidth <= 0 || shell.ActualHeight < 1.5) continue;
                    FadeIn(shell, offsetY: 6f, durationMs: 180);
                    StartHeight(shell, 0, shell.ActualHeight, shell.ActualWidth, durationMs: 200, clearOnComplete: true);
                }
            }
        }

        if (navigation) Enter(Body, navigation: true);
    }
}
