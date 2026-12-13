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
    private Border Panel(UIElement child, bool reading = false) => new() {
        Style = (Style)Application.Current.Resources[reading ? "Reading" : "Card"], Child = child
    };

    private FrameworkElement Row(JsonObject row)
    {
        var copy = Stack(3);
        copy.Children.Add(Label(row.Text("title"), "BodyStrong"));
        if (row.Text("note") != "") copy.Children.Add(Label(row.Text("note"), "Caption"));
        var end = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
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

    private FrameworkElement Listing(JsonObject card)
    {
        var rows = card.Rows("rows").ToList();
        if (rows.Count == 0) return Label(card.Text("empty") is { Length: > 0 } text ? text : page.Text("empty"));
        var interactive = rows.Any(r => r["key"] != null);
        var list = new ListView {
            SelectionMode = interactive ? ListViewSelectionMode.Single : ListViewSelectionMode.None,
            IsItemClickEnabled = interactive, MaxHeight = 510,
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
            ItemsSource = rows
        };
        AutomationProperties.SetName(list, card.Text("title"));
        list.ContainerContentChanging += (_, e) =>
        {
            if (e.InRecycleQueue || e.Item is not JsonObject row) return;
            e.ItemContainer.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            e.ItemContainer.Content = Row(row);
            AutomationProperties.SetName(e.ItemContainer, string.Join(" ", row.Text("title"), row.Text("note"), row.Text("value")));
            e.Handled = true;
        };
        list.SelectedItem = rows.Find(r => r.Flag("selected"));
        list.ItemClick += (_, e) => { if (e.ClickedItem is JsonObject row) Command(row.Text("key")); };
        return list;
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

    private FrameworkElement Card(JsonObject card, bool reading)
    {
        var content = Stack(10);
        if (card.Text("title") != "")
        {
            var title = Label(card.Text("title"), "Subtitle");
            if (card["key"] != null)
            {
                var link = new HyperlinkButton { Content = new SymbolIcon(Symbol.Forward) };
                AutomationProperties.SetName(link, card.Text("title"));
                link.Click += (_, _) => Command(card.Text("key"));
                content.Children.Add(Pair(title, link));
            }
            else content.Children.Add(title);
        }
        if (card.Text("note") != "") content.Children.Add(Label(card.Text("note"), "Caption"));
        if (card["fields"] != null || card["buttons"] != null) content.Children.Add(Toolbar(card));
        foreach (var field in card.Rows("settings")) content.Children.Add(Panel(Field(field)));
        if (card["points"] != null) content.Children.Add(Plot(card));
        if (card["rows"] != null && (card["points"] == null || card.Rows("rows").Any()))
            content.Children.Add(Listing(card));
        return card["settings"] != null || reading ? content : Panel(content);
    }

    private Grid Metrics()
    {
        var grid = new Grid { ColumnSpacing = 12 };
        foreach (var row in page.Rows("metrics"))
        {
            var item = Stack(3);
            item.Children.Add(Label(row.Text("title"), "Caption"));
            item.Children.Add(Label(row.Text("value"), "Title"));
            if (row.Text("note") != "") item.Children.Add(Label(row.Text("note"), "Caption"));
            if (row.Text("tip") != "") ToolTipService.SetToolTip(item, row.Text("tip"));
            Grid.SetColumn(item, grid.ColumnDefinitions.Count);
            grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.Children.Add(item);
        }
        return grid;
    }

    private void Repaint()
    {
        var offset = Scroll.VerticalOffset;
        var view = page.Text("view");
        var reading = view is "usage" or "devices" or "trends";
        var body = Stack(14);
        if (page["fields"] != null || page["buttons"] != null) body.Children.Add(Toolbar(page));
        if (page.Rows("metrics").Any()) body.Children.Add(reading ? Metrics() : Panel(Metrics()));
        var cards = page.Rows("cards").ToArray();
        if (view == "overview" && cards.Length == 6)
        {
            var grid = new Grid { ColumnSpacing = 12 };
            var left = Stack(12);
            var right = Stack(12);
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(3, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(2, GridUnitType.Star) });
            Grid.SetColumn(right, 1);
            grid.Children.Add(left);
            grid.Children.Add(right);
            foreach (var n in new[] { 0, 2, 4 }) left.Children.Add(Card(cards[n], false));
            foreach (var n in new[] { 1, 3, 5 }) right.Children.Add(Card(cards[n], false));
            body.Children.Add(grid);
        }
        else if (page["detail"] is JsonObject detail && cards.Length > 0)
        {
            var split = new Grid { ColumnSpacing = 20 };
            var list = Card(cards[0], true);
            var pane = Card(detail, true);
            split.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(2, GridUnitType.Star) });
            split.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(3, GridUnitType.Star) });
            split.Children.Add(list);
            split.Children.Add(pane);
            split.SizeChanged += (_, e) =>
            {
                bool stacked = e.NewSize.Width < 641;
                list.Visibility = VisibilityFor(!stacked);
                Grid.SetColumn(pane, stacked ? 0 : 1);
                Grid.SetColumnSpan(pane, stacked ? 2 : 1);
            };
            body.Children.Add(split);
            foreach (var other in cards.Skip(1)) body.Children.Add(Card(other, true));
        }
        else foreach (var card in cards) body.Children.Add(Card(card, reading));
        Body.Children.Clear();
        Body.Children.Add(reading ? Panel(body, true) : body);
        if (offset > 0) Scroll.ChangeView(null, offset, null, true);
    }
}
