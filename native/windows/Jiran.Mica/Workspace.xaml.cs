using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Input;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Windows.Graphics;
using Windows.UI.ViewManagement;

namespace Jiran.Mica;

public sealed partial class Workspace : Window
{
    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int X, Y; }

    [DllImport("user32.dll")]
    private static extern bool ClientToScreen(IntPtr hWnd, ref POINT lpPoint);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr hWnd);

    private readonly Action<object> send;
    private readonly IntPtr hwnd;
    private readonly Dictionary<string, NavigationViewItem> routes = new();
    private JsonObject page = new();
    private JsonObject? pending;
    private bool updating, ready, showing, minimized, maximized, pendingMaximize, hasInitPos, transitioning, noticeOpen, closingNotice, focusSurface;
    private double pendingScrollTop;
    private RectInt32? pendingInitRect, lastNormalClientRect;
    private int tracking, selection;
    private string route = "", language = "";
    private ElementTheme appliedTheme = ElementTheme.Default;
    private Windows.UI.Color appliedAccent;
    private bool appliedHighContrast;
    private readonly DispatcherTimer toast = new() { Interval = TimeSpan.FromSeconds(4) };
    private readonly DispatcherTimer bounds = new() { Interval = TimeSpan.FromMilliseconds(350) };
    private readonly DispatcherTimer curtainHide = new() { Interval = TimeSpan.FromMilliseconds(190) };
    private readonly DispatcherTimer curtainSafety = new() { Interval = TimeSpan.FromSeconds(2) };

    private ElementTheme EffectiveTheme => appliedTheme == ElementTheme.Default
        ? (SystemTheme() ?? Root.ActualTheme)
        : appliedTheme;

    private ElementTheme? SystemTheme()
    {
        try
        {
            var bg = colors.GetColorValue(UIColorType.Background);
            return (5 * bg.G + 2 * bg.R + bg.B) > 8 * 128 ? ElementTheme.Light : ElementTheme.Dark;
        }
        catch { return null; }
    }

    private ElementTheme ResolveTheme(JsonObject frame, JsonObject previous)
    {
        var pref = frame.Text("theme");
        if (pref == "light") return ElementTheme.Light;
        if (pref == "dark") return ElementTheme.Dark;
        var resolved = frame.Text("resolvedTheme");
        bool hostChanged = !ready || previous.Text("theme") != pref || previous.Text("resolvedTheme") != resolved;
        if (hostChanged && resolved is "light" or "dark")
            return resolved == "dark" ? ElementTheme.Dark : ElementTheme.Light;
        return SystemTheme() ?? (resolved == "dark" ? ElementTheme.Dark : ElementTheme.Light);
    }

    internal Workspace(Action<object> send)
    {
        this.send = send;
        BuildShell();
        hwnd = WinRT.Interop.WindowNative.GetWindowHandle(this);
        SystemBackdrop = new MicaBackdrop();
        ExtendsContentIntoTitleBar = true;
        if (File.Exists(System.IO.Path.Combine(AppContext.BaseDirectory, "Jiran.ico")))
            AppWindow.SetIcon(System.IO.Path.Combine(AppContext.BaseDirectory, "Jiran.ico"));
        AppWindow.Closing += (_, e) => { e.Cancel = true; send(new { type = "close" }); };
        UpdateMinimumSize();
        AppWindow.Changed += (_, e) =>
        {
            if (e.DidPositionChange || e.DidSizeChange) UpdateMinimumSize();
            if (!showing || AppWindow.Presenter is not OverlappedPresenter p) return;
            var hidden = p.State == OverlappedPresenterState.Minimized;
            if (hidden != minimized)
            {
                minimized = hidden;
                send(new { type = hidden ? "minimized" : "shown" });
            }
            if (hidden) return;
            var isMax = p.State == OverlappedPresenterState.Maximized;
            if (isMax != maximized)
            {
                maximized = isMax;
                bounds.Stop();
                if (!isMax && CurrentClientRect() is RectInt32 restored) lastNormalClientRect = restored;
                SendBounds(isMax);
            }
            else if (p.State == OverlappedPresenterState.Restored && (e.DidPositionChange || e.DidSizeChange))
            {
                if (CurrentClientRect() is RectInt32 current) lastNormalClientRect = current;
                bounds.Stop();
                bounds.Start();
            }
        };
        bounds.Tick += (_, _) =>
        {
            bounds.Stop();
            if (AppWindow.Presenter is not OverlappedPresenter { State: OverlappedPresenterState.Restored }) return;
            SendBounds(false);
        };
        curtainHide.Tick += (_, _) =>
        {
            curtainHide.Stop();
            if (transitioning) return;
            ResetOpacity(TransitionCurtain);
            TransitionCurtain.Visibility = Visibility.Collapsed;
            TransitionSpinner.IsActive = false;
        };
        curtainSafety.Tick += (_, _) =>
        {
            curtainSafety.Stop();
            if (transitioning && TransitionCurtain.Visibility == Visibility.Visible) SetTransition("reveal");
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
        Notice.Closing += (_, e) =>
        {
            if (closingNotice || !noticeOpen) return;
            if (!ready || !MotionEnabled || !noticeSlot.IsLoaded || noticeSlot.ActualHeight < 1.5)
            {
                noticeOpen = false;
                noticeSlot.Visibility = Visibility.Collapsed;
                return;
            }
            e.Cancel = true;
            SetNotice("", animate: true);
        };
        toast.Tick += (_, _) =>
        {
            toast.Stop();
            SetNotice(page.Text("notice"), animate: true);
        };
        Root.LostFocus += (_, _) => Replay();
        try { appliedAccent = colors.GetColorValue(UIColorType.Accent); } catch { }
        appliedHighContrast = accessibility.HighContrast;
        colors.ColorValuesChanged += (_, _) => DispatcherQueue.TryEnqueue(() =>
        {
            if (!ready || updating) return;
            bool themeChanged = false;
            var pref = page.Text("theme");
            if (pref is "" or "system" && SystemTheme() is ElementTheme next && next != appliedTheme)
            {
                appliedTheme = next;
                Root.RequestedTheme = next;
                SyncCaption(next);
                if (TransitionCurtain.Visibility == Visibility.Visible) TransitionCurtain.Background = CurtainBrush();
                themeChanged = true;
            }
            bool paletteChanged = accessibility.HighContrast != appliedHighContrast;
            appliedHighContrast = accessibility.HighContrast;
            try
            {
                var accent = colors.GetColorValue(UIColorType.Accent);
                if (accent != appliedAccent) { appliedAccent = accent; paletteChanged = true; }
            }
            catch { }
            if ((themeChanged || paletteChanged) && !Busy()) Repaint(new JsonObject(), false);
        });
        Root.ActualThemeChanged += (_, _) =>
        {
            if (!ready || updating) return;
            SyncCaption(EffectiveTheme);
            if (TransitionCurtain.Visibility == Visibility.Visible) TransitionCurtain.Background = CurtainBrush();
            if (!Busy()) Repaint(new JsonObject(), false);
        };
    }

    private SolidColorBrush CurtainBrush() => new(EffectiveTheme == ElementTheme.Dark
        ? Windows.UI.Color.FromArgb(255, 0x1A, 0x1A, 0x1A)
        : Windows.UI.Color.FromArgb(255, 0xF5, 0xF5, 0xF5));

    private bool TryGetClientOrigin(out POINT point)
    {
        point = default;
        return hwnd != IntPtr.Zero && ClientToScreen(hwnd, ref point);
    }

    private RectInt32? CurrentClientRect()
    {
        var size = AppWindow.ClientSize;
        if (size.Width <= 0 || size.Height <= 0) return null;
        if (!TryGetClientOrigin(out var origin)) return null;
        return new RectInt32(origin.X, origin.Y, size.Width, size.Height);
    }

    private void UpdateMinimumSize()
    {
        if (AppWindow.Presenter is not OverlappedPresenter presenter) return;
        uint dpi = hwnd != IntPtr.Zero ? GetDpiForWindow(hwnd) : 96;
        double scale = dpi > 0 ? dpi / 96.0 : 1.0;
        int minW = Math.Max(520, (int)Math.Round(520 * scale));
        int minH = Math.Max(480, (int)Math.Round(480 * scale));
        if (presenter.PreferredMinimumWidth != minW) presenter.PreferredMinimumWidth = minW;
        if (presenter.PreferredMinimumHeight != minH) presenter.PreferredMinimumHeight = minH;
    }

    private void ApplyClientRect(RectInt32 target, bool move)
    {
        if (target.Width <= 0 || target.Height <= 0) return;
        if (move) AppWindow.Move(new PointInt32(target.X, target.Y));
        UpdateMinimumSize();
        AppWindow.ResizeClient(new SizeInt32(target.Width, target.Height));
        if (!move) return;
        for (int pass = 0; pass < 2; pass++)
        {
            if (!TryGetClientOrigin(out var origin)) break;
            var pos = AppWindow.Position;
            int targetOuterX = target.X - (origin.X - pos.X);
            int targetOuterY = target.Y - (origin.Y - pos.Y);
            if (pos.X == targetOuterX && pos.Y == targetOuterY) break;
            AppWindow.Move(new PointInt32(targetOuterX, targetOuterY));
            UpdateMinimumSize();
            if (AppWindow.ClientSize.Width != target.Width || AppWindow.ClientSize.Height != target.Height)
                AppWindow.ResizeClient(new SizeInt32(target.Width, target.Height));
        }
    }

    private void SendBounds(bool isMax)
    {
        if (!isMax && CurrentClientRect() is RectInt32 live) lastNormalClientRect = live;
        if (lastNormalClientRect is RectInt32 r && r.Width > 0 && r.Height > 0)
            send(new { type = "bounds", x = r.X, y = r.Y, width = r.Width, height = r.Height, maximized = isMax });
        else
            send(new { type = "bounds", maximized = isMax });
    }

    private void FlushBounds()
    {
        bounds.Stop();
        bool isMax = AppWindow.Presenter is OverlappedPresenter { State: OverlappedPresenterState.Maximized };
        maximized = isMax;
        SendBounds(isMax);
    }

    private void SetTransition(string state)
    {
        curtainHide.Stop();
        curtainSafety.Stop();
        switch (state)
        {
            case "leaving":
                transitioning = true;
                Navigation.IsEnabled = false;
                Navigation.IsHitTestVisible = false;
                TransitionCurtain.Background = CurtainBrush();
                TransitionSpinner.IsActive = true;
                TransitionCurtain.IsHitTestVisible = true;
                TransitionCurtain.Visibility = Visibility.Visible;
                if (ready && MotionEnabled) FadeOpacity(TransitionCurtain, 0f, 1f, 150);
                else ResetOpacity(TransitionCurtain);
                FlushBounds();
                send(new { type = "transitionAck", scrollTop = Scroll.VerticalOffset, focusSurface });
                break;
            case "entering":
                transitioning = true;
                Navigation.IsEnabled = false;
                Navigation.IsHitTestVisible = false;
                TransitionCurtain.Background = CurtainBrush();
                TransitionSpinner.IsActive = true;
                TransitionCurtain.IsHitTestVisible = true;
                TransitionCurtain.Visibility = Visibility.Visible;
                ResetOpacity(TransitionCurtain);
                if (showing) curtainSafety.Start();
                break;
            case "reveal":
                transitioning = false;
                Navigation.IsEnabled = true;
                Navigation.IsHitTestVisible = true;
                TransitionCurtain.IsHitTestVisible = false;
                if (TransitionCurtain.Visibility != Visibility.Visible)
                {
                    TransitionSpinner.IsActive = false;
                    break;
                }
                if (!ready || !MotionEnabled)
                {
                    ResetOpacity(TransitionCurtain);
                    TransitionCurtain.Visibility = Visibility.Collapsed;
                    TransitionSpinner.IsActive = false;
                }
                else
                {
                    FadeOpacity(TransitionCurtain, 1f, 0f, 180);
                    curtainHide.Start();
                }
                break;
            case "cancel":
                transitioning = false;
                Navigation.IsEnabled = true;
                Navigation.IsHitTestVisible = true;
                TransitionCurtain.IsHitTestVisible = false;
                ResetOpacity(TransitionCurtain);
                TransitionCurtain.Visibility = Visibility.Collapsed;
                TransitionSpinner.IsActive = false;
                break;
        }
    }

    private void Command(string key, object? value = null, bool selectionChange = false)
    {
        if (updating || transitioning || string.IsNullOrEmpty(key)) return;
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
        content.RequestedTheme = EffectiveTheme;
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
                hasInitPos = frame.ContainsKey("x") && frame.ContainsKey("y");
                pendingInitRect = rect.Width > 0 && rect.Height > 0 ? rect : null;
                if (hasInitPos && pendingInitRect is RectInt32 initial) lastNormalClientRect = initial;
                pendingMaximize = frame.Flag("maximized");
                maximized = pendingMaximize;
                focusSurface = frame.Flag("focusSurface");
                pendingScrollTop = Math.Max(0, frame["scrollTop"]?.GetValue<double>() ?? 0);
                if (frame.Text("resolvedTheme") is "light" or "dark")
                {
                    appliedTheme = frame.Text("resolvedTheme") == "dark" ? ElementTheme.Dark : ElementTheme.Light;
                    Root.RequestedTheme = appliedTheme;
                }
                if (pendingInitRect is RectInt32 initTarget) ApplyClientRect(initTarget, hasInitPos);
                if (pendingScrollTop > 0)
                    DispatcherQueue.TryEnqueue(() => Scroll.ChangeView(null, pendingScrollTop, null, true));
                if (frame.Flag("entering")) SetTransition("entering");
                break;
            case "show":
                if (AppWindow.Presenter is OverlappedPresenter { State: OverlappedPresenterState.Minimized } minP) minP.Restore();
                showing = true;
                if (pendingMaximize && AppWindow.Presenter is OverlappedPresenter maxP)
                {
                    pendingMaximize = false;
                    pendingInitRect = null;
                    maximized = true;
                    maxP.Maximize();
                    if (!AppWindow.IsVisible) AppWindow.Show();
                    Activate();
                    if (maxP.State != OverlappedPresenterState.Maximized) maxP.Maximize();
                }
                else
                {
                    AppWindow.Show();
                    if (pendingInitRect is RectInt32 targetRect && !maximized)
                    {
                        pendingInitRect = null;
                        var live = CurrentClientRect();
                        if (live is null || live.Value.Width != targetRect.Width || live.Value.Height != targetRect.Height
                            || (hasInitPos && (live.Value.X != targetRect.X || live.Value.Y != targetRect.Y)))
                        {
                            ApplyClientRect(targetRect, hasInitPos);
                        }
                        if (CurrentClientRect() is RectInt32 settled) lastNormalClientRect = settled;
                    }
                    Activate();
                }
                if (transitioning && TransitionCurtain.Visibility == Visibility.Visible)
                {
                    curtainSafety.Stop();
                    curtainSafety.Start();
                }
                send(new { type = "shown" });
                break;
            case "hide":
                if (AppWindow.Presenter is OverlappedPresenter hideP)
                {
                    maximized = hideP.State == OverlappedPresenterState.Maximized;
                    pendingMaximize = maximized;
                }
                showing = false;
                AppWindow.Hide();
                break;
            case "transition":
                SetTransition(frame.Text("state"));
                break;
            case "dialog": _ = Dialog(frame); break;
            case "toast":
                SetNotice(frame.Text("message"), animate: true);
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
            if (frame["monitor"] is JsonObject spec)
            {
                value = await MonitorDialog(frame, spec);
                return;
            }
            var prompt = frame["initial"] != null;
            var input = new TextBox { Text = frame.Text("initial") };
            var dialog = new ContentDialog {
                XamlRoot = Root.XamlRoot, RequestedTheme = EffectiveTheme, Title = frame.Text("message"),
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

    private async Task<object?> MonitorDialog(JsonObject frame, JsonObject spec)
    {
        bool automatic = spec.Flag("automatic");
        var fields = Stack(10);
        var endpoint = new TextBox { Header = spec.Text("url"), PlaceholderText = "https://api.example.com/v1" };
        var model = new TextBox { Header = spec.Text("name"), Text = spec.Text("model"), MaxLength = 200 };
        var password = new PasswordBox { Header = spec.Text("key") };
        var count = new ComboBox { Header = spec.Text("count"), ItemsSource = new[] { 8, 12, 24 }, SelectedIndex = 1 };
        fields.Children.Add(Label(spec.Text("hint"), "Caption"));
        fields.Children.Add(endpoint);
        fields.Children.Add(model);
        fields.Children.Add(password);
        fields.Children.Add(count);
        var reference = new ComboBox { Header = spec.Text("reference"), MaxWidth = 390 };
        if (!automatic)
        {
            void UpdateReferences()
            {
                reference.Items.Clear();
                reference.Items.Add(new ComboBoxItem { Content = spec.Text("none"), Tag = "" });
                foreach (var row in spec.Rows("references").Where(r => r.Text("model") == model.Text.Trim()))
                    reference.Items.Add(new ComboBoxItem { Content = row.Text("title"), Tag = row.Text("id") });
                reference.SelectedIndex = 0;
            }
            UpdateReferences();
            model.TextChanged += (_, _) => UpdateReferences();
            fields.Children.Add(reference);
        }
        var dialog = new ContentDialog {
            XamlRoot = Root.XamlRoot, RequestedTheme = EffectiveTheme, Title = frame.Text("message"),
            Content = new ScrollViewer { Content = fields, MaxHeight = 450 },
            PrimaryButtonText = frame.Text("accept"), CloseButtonText = frame.Text("cancel"),
            DefaultButton = ContentDialogButton.Close
        };
        if (await dialog.ShowAsync() != ContentDialogResult.Primary) return null;
        return new { automatic, baseUrl = endpoint.Text.Trim(), model = model.Text.Trim(), apiKey = password.Password,
            probeCount = count.SelectedItem, referenceId = (reference.SelectedItem as ComboBoxItem)?.Tag };
    }

    private static Visibility VisibilityFor(bool show) => show ? Visibility.Visible : Visibility.Collapsed;

    private void SetNotice(string message, bool animate)
    {
        bool show = message.Length > 0;
        if (show)
        {
            bool wasClosed = !noticeOpen;
            double from = noticeSlot.Visibility == Visibility.Visible && noticeSlot.ActualHeight > 0
                ? noticeSlot.ActualHeight : 0;
            if (heightStates.TryGetValue(noticeSlot, out var active) && active.Storyboard != null)
            {
                from = noticeSlot.ActualHeight;
                StopHeight(noticeSlot, clearHeight: true);
            }
            noticeOpen = true;
            Notice.Message = message;
            Notice.IsOpen = true;
            noticeSlot.IsHitTestVisible = true;
            ResetOpacity(noticeSlot);
            noticeSlot.Visibility = Visibility.Visible;
            if (!animate || !ready || !MotionEnabled) return;
            double width = noticeSlot.ActualWidth > 0 ? noticeSlot.ActualWidth
                : Math.Max(0, surface.ActualWidth - 48);
            if (width <= 0) return;
            noticeSlot.Height = double.NaN;
            noticeSlot.UpdateLayout();
            double target = noticeSlot.ActualHeight;
            if (target >= 1.5 && Math.Abs(target - from) >= 1.5)
            {
                if (wasClosed) FadeOpacity(noticeSlot, 0f, 1f, 180);
                StartHeight(noticeSlot, from, target, width, durationMs: 200, clearOnComplete: true);
            }
            return;
        }
        if (!noticeOpen && noticeSlot.Visibility == Visibility.Collapsed)
        {
            Notice.Message = "";
            return;
        }
        noticeOpen = false;
        if (!animate || !ready || !MotionEnabled || !noticeSlot.IsLoaded || noticeSlot.ActualHeight < 1.5)
        {
            StopHeight(noticeSlot, clearHeight: true);
            ResetOpacity(noticeSlot);
            closingNotice = true;
            try { Notice.IsOpen = false; } finally { closingNotice = false; }
            Notice.Message = "";
            noticeSlot.Visibility = Visibility.Collapsed;
            noticeSlot.IsHitTestVisible = true;
            return;
        }
        double current = noticeSlot.ActualHeight;
        double w = noticeSlot.ActualWidth;
        StopHeight(noticeSlot, clearHeight: false);
        noticeSlot.IsHitTestVisible = false;
        FadeOpacity(noticeSlot, 1f, 0f, 160);
        StartHeight(noticeSlot, current, 0, w, durationMs: 190, clearOnComplete: true, onComplete: () =>
        {
            if (noticeOpen) return;
            ResetOpacity(noticeSlot);
            closingNotice = true;
            try { Notice.IsOpen = false; } finally { closingNotice = false; }
            Notice.Message = "";
            noticeSlot.Visibility = Visibility.Collapsed;
            noticeSlot.IsHitTestVisible = true;
        });
    }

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
            var nextTheme = ResolveTheme(frame, previous);
            bool themeChanged = appliedTheme != nextTheme;
            appliedTheme = nextTheme;
            Root.RequestedTheme = nextTheme;
            if (TransitionCurtain.Visibility == Visibility.Visible) TransitionCurtain.Background = CurtainBrush();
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
            SyncCaption(nextTheme);
            bool navigation = previous.Text("view") != view;
            bool restyle = themeChanged || previous.Text("locale") != language;
            bool animateChrome = ready && !navigation && !restyle && MotionEnabled;
            double headBeforeH = 0, headBeforeW = 0;
            bool metaWasHidden = Meta.Visibility == Visibility.Collapsed;
            if (animateChrome && head.IsLoaded && head.ActualHeight > 0 && head.ActualWidth > 0)
            {
                headBeforeH = head.ActualHeight;
                headBeforeW = head.ActualWidth;
                StopHeight(head, clearHeight: true);
            }
            else if (navigation || restyle)
            {
                StopHeight(head, clearHeight: true);
            }
            Heading.Text = frame.Text("title");
            Meta.Text = frame.Text("meta");
            Meta.Visibility = VisibilityFor(Meta.Text != "");
            if (animateChrome && headBeforeH > 0 && (metaWasHidden != (Meta.Visibility == Visibility.Collapsed)))
            {
                if (metaWasHidden && Meta.Visibility == Visibility.Visible) FadeIn(Meta);
                head.UpdateLayout();
                if (head.ActualWidth > 0 && Math.Abs(head.ActualWidth - headBeforeW) < 0.5
                    && Math.Abs(head.ActualHeight - headBeforeH) >= 1.5)
                {
                    StartHeight(head, headBeforeH, head.ActualHeight, head.ActualWidth, durationMs: 180, clearOnComplete: true);
                }
            }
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
                SetNotice(frame.Text("notice"), animate: animateChrome);
            }
            Repaint(navigation || restyle ? new JsonObject() : previous, ready && navigation);
            if (changed) Scroll.ChangeView(null, 0, null, true);
            route = next;
            if (!ready)
            {
                Content = Root;
                SetTitleBar(Caption);
                SyncCaption(appliedTheme);
                if (pendingInitRect is RectInt32 initBounds) ApplyClientRect(initBounds, hasInitPos);
                ready = true;
                send(new { type = "ready" });
            }
        }
        finally { updating = false; }
    }

    private void SyncCaption(ElementTheme theme)
    {
        if (AppWindowTitleBar.IsCustomizationSupported())
        {
            AppWindow.TitleBar.PreferredTheme = theme == ElementTheme.Dark
                ? TitleBarTheme.Dark
                : TitleBarTheme.Light;
        }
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
