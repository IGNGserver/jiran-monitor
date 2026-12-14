using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using System.Text.Json.Nodes;

namespace Jiran.Mica;

public sealed partial class Workspace
{
    private static StackPanel Stack(double spacing = 8) => new() { Spacing = spacing };

    private static TextBlock Label(string text, string style = "Body") => new() {
        Text = text, TextWrapping = TextWrapping.Wrap, VerticalAlignment = VerticalAlignment.Center,
        Style = (Style)Application.Current.Resources[style + "TextBlockStyle"]
    };

    private static Grid Pair(FrameworkElement first, FrameworkElement last, double gap = 12)
    {
        var grid = new Grid { ColumnSpacing = gap };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        Grid.SetColumn(last, 1);
        grid.Children.Add(first);
        grid.Children.Add(last);
        return grid;
    }

    private static void Choices(ComboBox box, JsonNode? field)
    {
        box.Items.Clear();
        AutomationProperties.SetName(box, field.Text("title"));
        foreach (var option in field.Rows("items"))
        {
            var item = new ComboBoxItem { Content = option.Text("title"), Tag = option.Text("value") };
            box.Items.Add(item);
            if (option.Text("value") == field.Text("selected")) box.SelectedItem = item;
        }
    }

    private static void Selectors(SelectorBar bar, JsonNode? field)
    {
        bar.Visibility = VisibilityFor(field != null);
        AutomationProperties.SetName(bar, field.Text("title") + field.Text("label"));
        // Keep the template, focus and in-flight selection indicator attached.
        // A custom range can append/remove a single option.
        int index = 0;
        SelectorBarItem? selected = null;
        foreach (var option in field.Rows("items"))
        {
            var key = option.Text("value");
            if (index >= bar.Items.Count || bar.Items[index].Tag as string != key)
                bar.Items.Insert(index, new SelectorBarItem { Tag = key });
            var item = bar.Items[index++];
            if (item.Text != option.Text("title")) item.Text = option.Text("title");
            if (key == field.Text("selected")) selected = item;
        }
        if (!ReferenceEquals(bar.SelectedItem, selected)) bar.SelectedItem = selected;
        while (bar.Items.Count > index) bar.Items.RemoveAt(bar.Items.Count - 1);
    }

    private Button ActionButton(JsonNode action)
    {
        var button = new Button { Content = action.Text("title"), IsEnabled = !action.Flag("disabled") };
        if (action.Flag("primary") && Application.Current.Resources.TryGetValue("AccentButtonStyle", out var style)) button.Style = (Style)style;
        var key = action.Text("key");
        button.Click += (_, _) => Command(key);
        return button;
    }

    private FrameworkElement Field(JsonObject field, bool shortForm = false)
    {
        var key = field.Text("key");
        var title = field.Text("title");
        var value = field.Text("selected");
        FrameworkElement element;
        switch (field.Text("kind"))
        {
            case "switch":
                var toggle = new ToggleSwitch { IsOn = field.Flag("checked") };
                toggle.Toggled += (_, _) => Command(key, toggle.IsOn);
                element = toggle;
                break;
            case "radio":
                var radio = new RadioButtons();
                foreach (var item in field.Rows("items"))
                {
                    radio.Items.Add(new RadioButton { Content = item.Text("title"), Tag = item.Text("value") });
                    if (value == item.Text("value")) radio.SelectedIndex = radio.Items.Count - 1;
                }
                radio.SelectionChanged += (_, _) => {
                    if (radio.SelectedItem is RadioButton item && item.Tag?.ToString() != value) Command(key, item.Tag);
                };
                element = radio;
                break;
            case "text":
            case "password":
                var secret = field.Text("kind") == "password";
                var password = new PasswordBox { PlaceholderText = field.Text("placeholder"), Width = 235 };
                var text = new TextBox { Text = value, PlaceholderText = field.Text("placeholder"), Width = 235 };
                var save = new Button { Content = page.Text("save") };
                Control input = secret ? password : text;
                AutomationProperties.SetName(input, title);
                save.Click += (_, _) => {
                    Command(key, secret ? password.Password : text.Text.Trim());
                    if (secret) password.Password = "";
                };
                element = Pair(input, save);
                break;
            case "search":
                var search = new AutoSuggestBox { Text = value, PlaceholderText = title, QueryIcon = new SymbolIcon(Symbol.Find), MinWidth = 188 };
                search.QuerySubmitted += (_, e) => Command(key, e.QueryText);
                search.TextChanged += (_, e) => {
                    if (e.Reason == AutoSuggestionBoxTextChangeReason.UserInput && search.Text.Length == 0) Command(key, "");
                };
                element = search;
                break;
            default:
                var box = new ComboBox { MinWidth = 128, MaxWidth = 280, IsEnabled = !field.Flag("disabled") };
                Choices(box, field);
                Track(box);
                box.SelectionChanged += (_, _) => {
                    if (box.SelectedItem is ComboBoxItem item) Command(key, item.Tag);
                };
                element = box;
                break;
        }
        element.VerticalAlignment = VerticalAlignment.Center;
        AutomationProperties.SetName(element, title);
        AutomationProperties.SetAutomationId(element, field.Text("id"));
        if (shortForm)
        {
            ToolTipService.SetToolTip(element, title);
            return element;
        }
        var copy = Stack(3);
        copy.Children.Add(Label(title));
        if (field.Text("note") != "") copy.Children.Add(Label(field.Text("note"), "Caption"));
        copy.VerticalAlignment = VerticalAlignment.Center;
        return Pair(copy, element);
    }

    private void OpenFilter()
    {
        if (page["filter"] is not JsonObject filter) return;
        var panel = Stack(12);
        panel.RequestedTheme = EffectiveTheme;
        var flyout = new Flyout { Content = panel };
        foreach (var field in filter.Rows("fields"))
        {
            var control = Field(field);
            panel.Children.Add(control);
            if (control is Grid grid && grid.Children[1] is ComboBox box)
                box.SelectionChanged += (_, _) => flyout.Hide();
        }
        foreach (var action in filter.Rows("buttons"))
        {
            var button = ActionButton(action);
            button.Click += (_, _) => flyout.Hide();
            panel.Children.Add(button);
        }
        flyout.Opened += (_, _) => tracking++;
        flyout.Closed += (_, _) => { tracking--; Replay(); };
        flyout.ShowAt(Filter);
    }

    private void OpenDates()
    {
        if (page["range"] is not JsonObject range) return;
        var panel = Stack(12);
        panel.RequestedTheme = EffectiveTheme;
        var flyout = new Flyout { Content = panel };
        Func<DateTime> Picker(string name, string key)
        {
            var date = DateTime.Parse(range.Text(key), System.Globalization.CultureInfo.InvariantCulture);
            var calendar = new CalendarDatePicker { Date = date, Header = range.Text(name) };
            var time = new TimePicker { Time = date.TimeOfDay, ClockIdentifier = "24HourClock", Header = range.Text(name) };
            panel.Children.Add(calendar);
            panel.Children.Add(time);
            return () => (calendar.Date?.Date ?? DateTime.MinValue) + time.Time;
        }
        var start = Picker("from", "start");
        var end = Picker("to", "end");
        var error = Label(range.Text("invalid"));
        error.Visibility = Visibility.Collapsed;
        panel.Children.Add(error);
        var apply = new Button { Content = range.Text("apply") };
        apply.Click += (_, _) =>
        {
            var a = start();
            var b = end();
            if (a.Year < 2 || b <= a) { error.Visibility = Visibility.Visible; return; }
            Command("range", new[] { a.ToString("yyyy-MM-ddTHH:mm"), b.ToString("yyyy-MM-ddTHH:mm") });
            flyout.Hide();
        };
        var clear = new Button { Content = range.Text("clear") };
        clear.Click += (_, _) => { Command(range.Text("clearKey")); flyout.Hide(); };
        panel.Children.Add(Pair(clear, apply));
        flyout.Opened += (_, _) => tracking++;
        flyout.Closed += (_, _) => { tracking--; Replay(); };
        flyout.ShowAt(Dates);
    }
}
