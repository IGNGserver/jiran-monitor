using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Input;
using System.Text.Json.Nodes;
using Windows.Graphics;

namespace Jiran.Mica;

public sealed partial class Workspace : Window
{
    private readonly Action<object> send;
    private readonly Dictionary<string, NavigationViewItem> routes = new();
    private JsonObject page = new();
    private JsonObject? pending;
    private bool updating, ready, showing, minimized;
    private int tracking, selection;
    private string route = "", language = "";
    private readonly DispatcherTimer toast = new() { Interval = TimeSpan.FromSeconds(4) };
    private readonly DispatcherTimer bounds = new() { Interval = TimeSpan.FromMilliseconds(350) };

    internal Workspace(Action<object> send)
    {
        this.send = send;
        BuildShell();
        SystemBackdrop = new MicaBackdrop();
        ExtendsContentIntoTitleBar = true;
        if (File.Exists(System.IO.Path.Combine(AppContext.BaseDirectory, "Jiran.ico")))
            AppWindow.SetIcon(System.IO.Path.Combine(AppContext.BaseDirectory, "Jiran.ico"));
        AppWindow.Closing += (_, e) => { e.Cancel = true; send(new { type = "close" }); };
        if (AppWindow.Presenter is OverlappedPresenter presenter)
        {
            presenter.PreferredMinimumWidth = 900;
            presenter.PreferredMinimumHeight = 600;
        }
        AppWindow.Changed += (_, e) =>
        {
            if (!showing || AppWindow.Presenter is not OverlappedPresenter p) return;
            var hidden = p.State == OverlappedPresenterState.Minimized;
            if (hidden != minimized)
            {
                minimized = hidden;
                send(new { type = hidden ? "minimized" : "shown" });
            }
            if (e.DidPositionChange || e.DidSizeChange) { bounds.Stop(); bounds.Start(); }
        };
        bounds.Tick += (_, _) =>
        {
            bounds.Stop();
            if (AppWindow.Presenter is not OverlappedPresenter { State: OverlappedPresenterState.Restored }) return;
            var pos = AppWindow.Position;
            var size = AppWindow.Size;
            send(new { type = "bounds", x = pos.X, y = pos.Y, width = size.Width, height = size.Height });
        };
        Refresh.Click += (_, _) => Command("refresh");
        Navigation.Loaded += (_, _) => SelectRoute();
        Navigation.ItemInvoked += (_, e) =>
        {
            if (e.InvokedItemContainer is NavigationViewItem item && item.Tag is string key)
                Command(key, selectionChange: true);
        };
        Navigation.BackRequested += (_, _) => Command(page.Text("backKey"));
        Devices.SelectionChanged += (_, _) =>
        {
            if (Devices.SelectedItem is ComboBoxItem item) Command(page["device"].Text("key"), item.Tag);
        };
        Track(Devices);
        Periods.SelectionChanged += (_, _) =>
        {
            if (Periods.SelectedItem?.Tag is string key && !updating) Command("period", key, true);
        };
        Tabs.SelectionChanged += (_, _) =>
        {
            if (Tabs.SelectedItem?.Tag is string key) Command(page["tabs"].Text("key"), key, true);
        };
        Dates.Click += (_, _) => OpenDates();
        Filter.Click += (_, _) => OpenFilter();
        toast.Tick += (_, _) =>
        {
            toast.Stop();
            Notice.Message = page.Text("notice");
            Notice.IsOpen = Notice.Message != "";
        };
        Root.LostFocus += (_, _) => Replay();
        Root.ActualThemeChanged += (_, _) =>
        {
            if (!ready || updating) return;
            SyncCaption();
            if (!Busy()) Repaint(new JsonObject(), false);
        };
    }

    private void Command(string key, object? value = null, bool selectionChange = false)
    {
        if (updating || string.IsNullOrEmpty(key)) return;
        pending = null;
        if (selectionChange) selection++;
        send(new { type = "command", key, value, selection, view = page.Text("view") });
    }

    private void Replay()
    {
        DispatcherQueue.TryEnqueue(() =>
        {
            if (pending != null && !Busy()) Apply(pending);
        });
    }

    private bool Busy() => tracking > 0 || (Root.XamlRoot != null &&
        FocusManager.GetFocusedElement(Root.XamlRoot) is TextBox or PasswordBox or AutoSuggestBox);

    private void Track(ComboBox box)
    {
        box.DropDownOpened += (_, _) => tracking++;
        box.DropDownClosed += (_, _) => { tracking--; Replay(); };
    }

    private void Popup(Button button, FrameworkElement content)
    {
        var flyout = new Flyout { Content = content };
        flyout.Opened += (_, _) => tracking++;
        flyout.Closed += (_, _) => { tracking--; Replay(); };
        flyout.ShowAt(button);
    }

    internal void Receive(JsonObject frame)
    {
        switch (frame.Text("type"))
        {
            case "init":
                var rect = new RectInt32(frame.Int("x"), frame.Int("y"), frame.Int("width"), frame.Int("height"));
                if (frame.ContainsKey("x")) AppWindow.MoveAndResize(rect);
                else AppWindow.Resize(new SizeInt32(rect.Width, rect.Height));
                break;
            case "show":
                if (AppWindow.Presenter is OverlappedPresenter { State: OverlappedPresenterState.Minimized } p) p.Restore();
                showing = true;
                AppWindow.Show();
                Activate();
                send(new { type = "shown" });
                break;
            case "hide": showing = false; AppWindow.Hide(); break;
            case "dialog": _ = Dialog(frame); break;
            case "toast":
                Notice.Message = frame.Text("message");
                Notice.IsOpen = true;
                toast.Stop(); toast.Start();
                break;
            case "page":
                // Don't rewind a fast series of native clicks on earlier replies.
                if (frame.Int("selection") < selection) break;
                if (frame.Flag("quiet") && Busy()) pending = frame;
                else Apply(frame);
                break;
        }
    }

    private async Task Dialog(JsonObject frame)
    {
        tracking++;
        object? value = null;
        try
        {
            var prompt = frame["initial"] != null;
            var input = new TextBox { Text = frame.Text("initial") };
            var dialog = new ContentDialog {
                XamlRoot = Root.XamlRoot, Title = frame.Text("message"),
                Content = prompt ? input : null, PrimaryButtonText = frame.Text("accept"),
                CloseButtonText = frame.Text("cancel"), DefaultButton = ContentDialogButton.Close
            };
            if (await dialog.ShowAsync() == ContentDialogResult.Primary) value = prompt ? input.Text : true;
        }
        finally
        {
            send(new { type = "dialogResult", id = frame.Int("id"), value });
            tracking--;
            Replay();
        }
    }

    private static Visibility VisibilityFor(bool show) => show ? Visibility.Visible : Visibility.Collapsed;

    private void Apply(JsonObject frame)
    {
        pending = null;
        updating = true;
        string view = frame.Text("view");
        var next = view + "/" + frame["tabs"].Text("selected");
        bool changed = route != next;
        var previous = page;
        page = frame;
        try
        {
            Root.RequestedTheme = frame.Text("theme") switch {
                "light" => ElementTheme.Light, "dark" => ElementTheme.Dark, _ => ElementTheme.Default };
            if (!ready || language != frame.Text("locale"))
            {
                language = frame.Text("locale");
                if (language != "") Root.Language = language;
                BuildNavigation();
            }
            Title = Caption.Title = frame.Text("brand");
            if (Navigation.PaneFooter is Button status) status.Content = frame.Text("live");
            if (Navigation.IsLoaded) SelectRoute();
            Navigation.IsBackButtonVisible = frame["backKey"] != null
                ? NavigationViewBackButtonVisible.Visible : NavigationViewBackButtonVisible.Collapsed;
            Navigation.IsBackEnabled = frame["backKey"] != null;
            SyncCaption();
            Heading.Text = frame.Text("title");
            Meta.Text = frame.Text("meta");
            Meta.Visibility = VisibilityFor(Meta.Text != "");
            Refresh.Label = frame.Text("refresh");
            Scope.Visibility = VisibilityFor(frame["periods"] != null || frame["device"] != null);
            Devices.Visibility = VisibilityFor(frame["device"] != null);
            if (!JsonNode.DeepEquals(previous["device"], frame["device"])) Choices(Devices, frame["device"]);
            if (!JsonNode.DeepEquals(previous["periods"], frame["periods"])) Selectors(Periods, frame["periods"]);
            if (!JsonNode.DeepEquals(previous["tabs"], frame["tabs"])) Selectors(Tabs, frame["tabs"]);
            Dates.Visibility = VisibilityFor(frame["range"] != null);
            AutomationProperties.SetName(Dates, frame["range"].Text("title"));
            ToolTipService.SetToolTip(Dates, frame["range"].Text("title"));
            Tools.Visibility = VisibilityFor(frame["tabs"] != null);
            Filter.Visibility = VisibilityFor(frame["filter"] != null);
            Filter.Label = frame["filter"].Text("title");
            if (previous.Text("notice") != frame.Text("notice"))
            {
                toast.Stop();
                Notice.Message = frame.Text("notice");
                Notice.IsOpen = Notice.Message != "";
            }
            bool navigation = previous.Text("view") != view;
            bool restyle = previous.Text("theme") != frame.Text("theme") || previous.Text("locale") != language;
            Repaint(navigation || restyle ? new JsonObject() : previous, ready && navigation);
            if (changed) Scroll.ChangeView(null, 0, null, true);
            route = next;
            if (!ready)
            {
                Content = Root;
                SetTitleBar(Caption);
                ready = true;
                send(new { type = "ready" });
            }
        }
        finally { updating = false; }
    }

    private void SyncCaption()
    {
        AppWindow.TitleBar.ButtonForegroundColor = (Heading.Foreground as SolidColorBrush)?.Color;
    }

    private void SelectRoute()
    {
        if (routes.TryGetValue(page.Text("view"), out var item) && !ReferenceEquals(Navigation.SelectedItem, item))
            Navigation.SelectedItem = item;
    }

    private void BuildNavigation()
    {
        Navigation.MenuItems.Clear();
        Navigation.FooterMenuItems.Clear();
        routes.Clear();
        foreach (var row in page.Rows("nav"))
        {
            var id = row.Text("value");
            if (id is "overview" or "devices")
                Navigation.MenuItems.Add(new NavigationViewItemHeader { Content = page.Text(id == "overview" ? "insights" : "resources") });
            var symbol = id switch {
                "overview" => Symbol.Home, "usage" => Symbol.List, "trends" => Symbol.View,
                "devices" => Symbol.World, "limits" => Symbol.Clock, _ => Symbol.Setting
            };
            var item = new NavigationViewItem { Content = row.Text("title"), Icon = new SymbolIcon(symbol), Tag = row.Text("key") };
            routes[id] = item;
            if (id == "settings") Navigation.FooterMenuItems.Add(item);
            else Navigation.MenuItems.Add(item);
        }
        var sync = new Button { Content = page.Text("live"), Margin = new Thickness(12, 4, 12, 12) };
        sync.Click += (_, _) => {
            var panel = Stack();
            foreach (var row in page.Rows("sync")) panel.Children.Add(Row(row));
            Popup(sync, panel);
        };
        Navigation.PaneFooter = sync;
    }
}
