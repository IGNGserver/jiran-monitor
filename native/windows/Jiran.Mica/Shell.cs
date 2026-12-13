using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Media;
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
    private readonly TextBlock Heading = Label("", "Title"), Meta = Label("", "Caption");
    private readonly AppBarButton Refresh = new() { Icon = new SymbolIcon(Symbol.Refresh) };
    private readonly InfoBar Notice = new();
    private readonly ComboBox Devices = new() { MaxWidth = 240, VerticalAlignment = VerticalAlignment.Center };
    private readonly SelectorBar Periods = new(), Tabs = new();
    private readonly Button Dates = new() { Content = new SymbolIcon(Symbol.Calendar) }, Filter = new();
    private readonly ScrollViewer Scroll = new() { HorizontalContentAlignment = HorizontalAlignment.Stretch };
    private readonly StackPanel Body = new() { Padding = new Thickness(0, 0, 12, 24) };
    private Grid Scope = null!, Tools = null!;

    private static void Add(Grid grid, FrameworkElement child, bool expand = false)
    {
        Grid.SetRow(child, grid.RowDefinitions.Count);
        grid.RowDefinitions.Add(new RowDefinition { Height = expand ? new GridLength(1, GridUnitType.Star) : GridLength.Auto });
        grid.Children.Add(child);
    }

    private void BuildShell()
    {
        var clear = new SolidColorBrush(Colors.Transparent);
        Navigation.Resources["NavigationViewContentBackground"] = clear;
        Navigation.Resources["NavigationViewContentGridBorderThickness"] = new Thickness(0);
        Add(Root, Caption);
        Add(Root, Navigation, true);
        var surface = new Grid { Padding = new Thickness(28, 16, 20, 0) };
        Navigation.Content = surface;
        var title = Stack(1);
        title.Children.Add(Heading);
        title.Children.Add(Meta);
        var commands = new CommandBar { Background = clear, DefaultLabelPosition = CommandBarDefaultLabelPosition.Right };
        commands.PrimaryCommands.Add(Refresh);
        var head = Pair(title, commands);
        head.Margin = new Thickness(0, 0, 12, 12);
        Add(surface, head);
        Add(surface, Notice);
        Dates.Style = (Style)Application.Current.Resources["SubtleButtonStyle"];
        var dates = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        dates.Children.Add(Periods);
        dates.Children.Add(Dates);
        Scope = Pair(Devices, dates);
        Tools = Pair(Tabs, Filter);
        Scope.Margin = Tools.Margin = new Thickness(0, 0, 12, 12);
        Add(surface, Scope);
        Add(surface, Tools);
        Scroll.Content = Body;
        Add(surface, Scroll, true);
        Content = Root;
    }
}
