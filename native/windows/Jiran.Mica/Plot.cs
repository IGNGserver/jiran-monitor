using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Shapes;
using System.Text.Json.Nodes;

namespace Jiran.Mica;

public sealed partial class Workspace
{
    private readonly Windows.UI.ViewManagement.UISettings colors = new();

    private SolidColorBrush SeriesBrush(int index)
    {
        var offset = new[] { 0, 2, -2, 1, -1, 3, -3 };
        var settings = colors;
        var variant = offset[index % offset.Length] * (Root.ActualTheme == ElementTheme.Dark ? 1 : -1);
        var tone = Windows.UI.ViewManagement.UIColorType.Accent + variant;
        return new SolidColorBrush(settings.GetColorValue(tone));
    }

    private FrameworkElement Plot(JsonObject card)
    {
        var points = card.Rows("points").ToArray();
        if (points.Length == 0) return Label(card.Text("empty"));
        var heat = card.Flag("heat");
        var line = card.Flag("line");
        var chart = new Canvas { Height = heat ? 118 : 156, HorizontalAlignment = HorizontalAlignment.Stretch };
        var accent = SeriesBrush(0);
        var palette = Enumerable.Range(0, 9).Select(SeriesBrush).ToArray();
        double Maximum(JsonObject p) => Math.Max(p["value"]?.GetValue<double>() ?? 0,
            p["parts"]?.AsArray().Sum(x => x!.GetValue<double>()) ?? 0);
        var max = Math.Max(0.00001, points.Max(Maximum));
        chart.SizeChanged += (_, e) =>
        {
            chart.Children.Clear();
            var step = e.NewSize.Width / (heat ? Math.Ceiling(points.Length / 7.0) : points.Length);
            var height = chart.Height - 8;
            double? last = null;
            for (int i = 0; i < points.Length; i++)
            {
                var point = points[i];
                if (point["value"] == null) { last = null; continue; }
                double value = point["value"]!.GetValue<double>() / max;
                var x = (i + 0.5) * step;
                var y = height * (1 - value) + 4;
                void Draw(Shape shape, double left, double top)
                {
                    Canvas.SetLeft(shape, left);
                    Canvas.SetTop(shape, top);
                    var tip = point.Text("title") + " · " + point.Text("label");
                    ToolTipService.SetToolTip(shape, tip);
                    AutomationProperties.SetName(shape, tip);
                    chart.Children.Add(shape);
                }
                if (heat)
                {
                    double size = Math.Min(14, step - 2);
                    Draw(new Rectangle { Width = Math.Max(1, size), Height = 14, Fill = accent, Opacity = 0.1 + 0.9 * Math.Sqrt(Math.Clamp(value, 0, 1)) },
                        i / 7 * step, i % 7 * 17);
                }
                else if (line)
                {
                    if (last.HasValue && !point.Flag("gap")) chart.Children.Add(new Line { X1 = x - step, Y1 = last.Value, X2 = x, Y2 = y, Stroke = accent, StrokeThickness = 2 });
                    Draw(new Ellipse { Width = 7, Height = 7, Fill = accent }, x - 3.5, y - 3.5);
                    last = y;
                }
                else
                {
                    var values = point["parts"]?.AsArray().Select(v => v!.GetValue<double>() / max).ToArray();
                    if (values == null || values.Sum() <= 0) values = [value];
                    var bottom = height;
                    for (int n = 0; n < values.Length; n++)
                    {
                        if (values[n] <= 0) continue;
                        var h = values[n] * height;
                        bottom -= h;
                        Draw(new Rectangle { Width = Math.Max(0.5, step * 0.82), Height = h,
                            Fill = palette[n % palette.Length] }, i * step + step * 0.09, bottom);
                    }
                }
            }
        };
        var panel = Stack(4);
        panel.Children.Add(chart);
        panel.Children.Add(Pair(Label(points.First().Text("title"), "Caption"), Label(points.Last().Text("title"), "Caption")));
        return panel;
    }
}
