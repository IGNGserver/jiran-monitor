using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.UI.Xaml.Controls;

namespace Jiran.Mica;

public sealed partial class Workspace
{
    private readonly Grid Root = new();
    private readonly TitleBar Caption = new();
    private readonly NavigationView Navigation = new() {
        IsTitleBarAutoPaddingEnabled = false, IsSettingsVisible = false,
        IsBackButtonVisible = NavigationViewBackButtonVisible.Collapsed, OpenPaneLength = 240
    };
    private readonly Grid TransitionCurtain = new() {
        Visibility = Visibility.Collapsed, IsHitTestVisible = false,
        HorizontalAlignment = HorizontalAlignment.Stretch, VerticalAlignment = VerticalAlignment.Stretch
    };
    private readonly ProgressRing TransitionSpinner = new() {
        Width = 24, Height = 24, IsActive = false, HorizontalAlignment = HorizontalAlignment.Center
    };
    private readonly TextBlock Heading = Label("", "Title"), Meta = Label("", "Caption");
    private readonly AppBarButton Refresh = new() { Icon = new SymbolIcon(Symbol.Refresh) };
    private readonly InfoBar Notice = new() { Margin = new Thickness(0, 0, 12, 12) };
    private readonly Grid noticeSlot = new() { Visibility = Visibility.Collapsed, VerticalAlignment = VerticalAlignment.Top };
    private readonly ComboBox Devices = new() { MaxWidth = 240, VerticalAlignment = VerticalAlignment.Center };
    private readonly SelectorBar Periods = new(), Tabs = new();
    private readonly Button Dates = new() { Content = new SymbolIcon(Symbol.Calendar) };
    private readonly AppBarButton Filter = new() { Icon = new SymbolIcon(Symbol.Filter) };
    private readonly ScrollViewer Scroll = new() { HorizontalContentAlignment = HorizontalAlignment.Stretch };
    private readonly SplitView AccountPane = new() {
        PanePlacement = SplitViewPanePlacement.Right, DisplayMode = SplitViewDisplayMode.Overlay,
        OpenPaneLength = 560, IsPaneOpen = false
    };
    private readonly StackPanel AccountBody = new() { Padding = new Thickness(18), Spacing = 14 };
    private readonly ScrollViewer AccountScroll = new() { HorizontalContentAlignment = HorizontalAlignment.Stretch };
    private readonly StackPanel Body = new() { Padding = new Thickness(0, 0, 12, 10) };
    private Grid surface = null!, head = null!, Scope = null!, Tools = null!;

    private static void Add(Grid grid, FrameworkElement child, bool expand = false)
    {
        Grid.SetRow(child, grid.RowDefinitions.Count);
        grid.RowDefinitions.Add(new RowDefinition { Height = expand ? new GridLength(1, GridUnitType.Star) : GridLength.Auto });
        grid.Children.Add(child);
    }

    private void BuildShell()
    {
        var clear = new SolidColorBrush(Colors.Transparent);
        Add(Root, Caption);
        Add(Root, Navigation, true);
        surface = new Grid { Padding = new Thickness(28, 16, 20, 0) };
        AccountScroll.Content = AccountBody;
        AccountPane.Content = surface;
        AccountPane.Pane = AccountScroll;
        AccountPane.SizeChanged += (_, e) => AccountPane.OpenPaneLength = Math.Min(560, e.NewSize.Width);
        AccountPane.PaneClosing += (_, e) => {
            if (page["paneClose"] == null || updating) return;
            e.Cancel = true;
            if (!page["paneClose"].Flag("disabled")) Command(page["paneClose"].Text("key"));
        };
        Navigation.Content = AccountPane;
        var title = Stack(1);
        title.VerticalAlignment = VerticalAlignment.Top;
        title.Children.Add(Heading);
        title.Children.Add(Meta);
        var commands = new CommandBar { Background = clear, DefaultLabelPosition = CommandBarDefaultLabelPosition.Right };
        commands.PrimaryCommands.Add(Filter);
        commands.PrimaryCommands.Add(Refresh);
        head = Pair(title, commands);
        head.VerticalAlignment = VerticalAlignment.Top;
        Navigation.DisplayModeChanged += (_, _) => {
            head.Padding = new Thickness(Navigation.DisplayMode == NavigationViewDisplayMode.Minimal ? 48 : 0, 0, 0, 0);
        };
        head.Margin = new Thickness(0, 0, 12, 12);
        Add(surface, head);
        noticeSlot.Children.Add(Notice);
        Add(surface, noticeSlot);
        var dates = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        dates.Children.Add(Periods);
        dates.Children.Add(Dates);
        Scope = Pair(Devices, dates);
        Scope.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        Scope.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        void FitScope()
        {
            bool wrap = Devices.Visibility == Visibility.Visible && Scope.ActualWidth < Periods.ActualWidth + Dates.ActualWidth + 160;
            Grid.SetRow(dates, wrap ? 1 : 0);
            Grid.SetColumn(dates, wrap ? 0 : 1);
            Grid.SetColumnSpan(dates, wrap ? 2 : 1);
            Scope.RowSpacing = wrap ? 6 : 0;
        }
        Scope.SizeChanged += (_, _) => FitScope();
        Periods.SizeChanged += (_, _) => FitScope();
        Dates.SizeChanged += (_, _) => FitScope();
        Devices.SizeChanged += (_, _) => FitScope();
        Tools = new Grid();
        Tools.Children.Add(Tabs);
        Scope.Margin = Tools.Margin = new Thickness(0, 0, 12, 12);
        Add(surface, Scope);
        Add(surface, Tools);
        Scroll.Content = Body;
        Add(surface, Scroll, true);
        var curtainCard = new StackPanel {
            Spacing = 14, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center
        };
        var iconPath = System.IO.Path.Combine(AppContext.BaseDirectory, "Jiran.png");
        if (File.Exists(iconPath))
        {
            curtainCard.Children.Add(new Border {
                Width = 36, Height = 36, CornerRadius = new CornerRadius(10),
                HorizontalAlignment = HorizontalAlignment.Center,
                Child = new Image {
                    Source = new BitmapImage(new Uri(iconPath)),
                    Width = 36, Height = 36, Stretch = Stretch.UniformToFill
                }
            });
        }
        curtainCard.Children.Add(TransitionSpinner);
        TransitionCurtain.Children.Add(curtainCard);
        Grid.SetRow(TransitionCurtain, 0);
        Grid.SetRowSpan(TransitionCurtain, 2);
        Canvas.SetZIndex(TransitionCurtain, 100);
        Root.Children.Add(TransitionCurtain);
    }
}
