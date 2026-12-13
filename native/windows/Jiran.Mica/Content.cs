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
                var item = new MenuFlyoutItem { Text = action.Text("title") };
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
        foreach (var meter in row.Rows("meters")) result.Children.Add(Row(meter));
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
                    Padding = new Thickness(8, 3, 8, 3)
                };
                AutomationProperties.SetAutomationId(item, "record");
                last = -1;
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
        public readonly StackPanel Content = Stack(10);
        public FrameworkElement? Header, Note, Tools, Plot, Records;
        public FrameworkElement? Shell;
    }

    private readonly Dictionary<int, Region> regions = new();
    private FrameworkElement? Card(int index, JsonObject? old, JsonObject? card, bool reading, int direction)
    {
        if (card == null) { regions.Remove(index); return null; }
        if (!regions.TryGetValue(index, out var region))
        {
            regions[index] = region = new Region();
            region.Shell = card["settings"] != null || reading ? region.Content : Panel(region.Content);
            old = null;
        }
        if (JsonNode.DeepEquals(old, card)) return region.Shell;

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
        if (old == null || old.Text("note") != card.Text("note"))
            region.Note = card.Text("note") == "" ? null : Label(card.Text("note"), "Caption");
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

    private FrameworkElement? toolbar, metrics, loading;
    private readonly List<(TextBlock Title, TextBlock Value, TextBlock Note)> counters = new();
    private void UpdateMetrics(bool reading)
    {
        var rows = page.Rows("metrics").ToArray();
        int total = rows.Length;
        if (rows.Length == 0) { metrics = null; counters.Clear(); return; }
        if (counters.Count != rows.Length)
        {
            counters.Clear();
            var grid = new Grid { ColumnSpacing = 12 };
            metrics = reading ? grid : Panel(grid);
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
            title.Text = row.Text("title");
            value.Text = row.Text("value");
            note.Text = row.Text("note");
            note.Visibility = VisibilityFor(note.Text.Length > 0);
            if (row["tip"] != null) ToolTipService.SetToolTip(value, row.Text("tip"));
            else value.ClearValue(ToolTipService.ToolTipProperty);
        }
    }

    private Grid? columns;
    private StackPanel left = null!, right = null!;
    private void Columns(bool overview)
    {
        columns = new Grid { ColumnSpacing = overview ? 12 : 20 };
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
        if (reset)
        {
            Body.Children.Clear();
            columns = null;
            counters.Clear();
            regions.Clear();
            loading = toolbar = metrics = null;
        }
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
        toolbar = UpdateToolbar(toolbar, previous, page);
        if (reset || !JsonNode.DeepEquals(previous["metrics"], page["metrics"])) UpdateMetrics(reading);

        int direction = Direction(page["tabs"], previous["tabs"].Text("selected"));
        scopeDirection = view == "trends"
            ? Direction(page.Rows("fields").FirstOrDefault(f => f.Text("id") == "trendsRange"),
                previous.Rows("fields").FirstOrDefault(f => f.Text("id") == "trendsRange").Text("selected"))
            : Direction(page["periods"], previous["periods"].Text("selected"));
        var old = previous.Rows("cards").ToArray();
        var cards = page.Rows("cards").ToArray();
        var body = view == "usage" ? new List<UIElement?> { loading, metrics, toolbar }
            : new List<UIElement?> { loading, toolbar, metrics };
        FrameworkElement? At(int i) => Card(i, old.ElementAtOrDefault(i), cards[i], reading, direction);
        for (int i = cards.Length; i < old.Length; i++) regions.Remove(i);
        bool overview = view == "overview";
        if ((overview && cards.Length == 6) || (view is "usage" or "devices" && cards.Length > 0))
        {
            if (columns == null) Columns(overview);
            if (overview)
            {
                Arrange(left, At(0), At(2), At(4));
                Arrange(right, At(1), At(3), At(5));
            }
            else
            {
                Arrange(left, At(0));
                Arrange(right, Card(-1, previous["detail"] as JsonObject, page["detail"] as JsonObject, true, direction));
            }
            FitColumns(overview);
            body.Add(columns);
            if (!overview) for (int i = 1; i < cards.Length; i++) body.Add(At(i));
        }
        else
        {
            columns = null;
            regions.Remove(-1);
            for (int i = 0; i < cards.Length; i++) body.Add(At(i));
        }
        Body.Spacing = 14;
        Arrange(Body, body.ToArray());
        if (navigation) Enter(Body, navigation: true);
    }
}
