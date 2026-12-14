using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Shapes;
using System.Text.Json.Nodes;
using Windows.Foundation;
using ShapePath = Microsoft.UI.Xaml.Shapes.Path;

namespace Jiran.Mica;

public sealed partial class Workspace
{
    private static string PlotValue(double value, JsonNode? spec, bool compact = false)
    {
        if (spec.Text("metric") == "activeTime")
        {
            if (value >= 3600000) return $"{value / 3600000:0.##}h";
            if (value >= 60000) return $"{value / 60000:0.##}m";
            return $"{value / 1000:0.##}s";
        }
        var currency = spec?["currency"];
        var prefix = currency.Text("symbol");
        value *= currency?["rate"]?.GetValue<double>() ?? 1;
        if (compact)
        {
            if (value >= 1e9) return $"{prefix}{value / 1e9:0.##}B";
            if (value >= 1e6) return $"{prefix}{value / 1e6:0.##}M";
            if (value >= 1e3) return $"{prefix}{value / 1e3:0.##}K";
        }
        if (value is > 0 and < 0.0001) return $"{prefix}{value:G3}";
        if (currency != null && !compact) return prefix + value.ToString(value >= 1 ? "F2" : "F4");
        return prefix + value.ToString("#,0.####");
    }

    private static string PlotTip(PlotPoint point, JsonNode? spec, JsonObject[] series)
    {
        var title = point.Start.ToString("yyyy-MM-dd");
        if (point.End != point.Start) title += $" – {point.End:yyyy-MM-dd}";
        if (point.Value is not double total) return title + " · —";
        string text = title + " · " + (point.Label != "" ? point.Label : PlotValue(total, spec));
        if (point.Partial) text += " · " + spec.Text("incomplete");
        for (int i = 0; i < Math.Min(series.Length, point.Parts.Length); i++)
        {
            var part = point.Parts[i];
            if (part > 0) text += "\n" + series[i].Text("title") + "   " + PlotValue(part, spec)
                + (total > 0 ? $"   {part / total:P1}" : "");
        }
        return text;
    }

    private static void DrawLine(Canvas chart, PlotPoint[] points, Func<PlotPoint, double> x, Func<double, double> y,
        SolidColorBrush accent, Brush surface, bool highContrast)
    {
        var gradient = new LinearGradientBrush { StartPoint = new Point(0, 0), EndPoint = new Point(0, 1) };
        gradient.GradientStops.Add(new GradientStop { Color = accent.Color, Offset = 0 });
        gradient.GradientStops.Add(new GradientStop { Color = Microsoft.UI.Colors.Transparent, Offset = 1 });
        int latest = Array.FindLastIndex(points, p => p.Value.HasValue);
        for (int i = 0; i <= latest; i++)
        {
            if (!points[i].Value.HasValue) continue;
            int first = i;
            var trace = new Polyline { Stroke = accent, StrokeThickness = 3, StrokeLineJoin = PenLineJoin.Round,
                StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round };
            var area = new Polygon { Fill = gradient, Opacity = 0.16 };
            area.Points.Add(new Point(x(points[i]), y(0)));
            while (true)
            {
                var point = new Point(x(points[i]), y(points[i].Value!.Value));
                trace.Points.Add(point);
                area.Points.Add(point);
                if (i == latest || !points[i + 1].Value.HasValue ||
                    points[i + 1].Start.DayNumber != points[i].Start.DayNumber + 1) break;
                i++;
            }
            area.Points.Add(new Point(x(points[i]), y(0)));
            if (first < i)
            {
                if (!highContrast) chart.Children.Add(area);
                chart.Children.Add(trace);
            }
            if (first == i || i == latest)
            {
                var dot = new Ellipse { Width = 10, Height = 10, StrokeThickness = 2, Stroke = surface, Fill = accent };
                Canvas.SetLeft(dot, x(points[i]) - 5);
                Canvas.SetTop(dot, y(points[i].Value!.Value) - 5);
                chart.Children.Add(dot);
            }
        }
    }

    private void DrawBars(Canvas chart, PlotPoint[] points, Func<PlotPoint, double> x, Func<double, double> y,
        double step, JsonObject[] series, SolidColorBrush accent)
    {
        // Batch all rectangles of the same colour into one hit-test-free path.
        var layers = new Dictionary<int, PathGeometry>();
        foreach (var point in points)
        {
            if (point.Value is not double total) continue;
            bool stacked = point.Parts.Any(v => v > 0);
            double[] parts = stacked ? point.Parts : [total];
            var top = Array.FindLastIndex(parts, v => v > 0);
            double width = Math.Min(44, step * (point.End.DayNumber - point.Start.DayNumber + 1) * 0.76);
            double left = x(point) - width / 2, right = left + width;
            double sum = 0;
            for (int i = 0; i <= top; i++)
            {
                if (parts[i] <= 0) continue;
                var bottom = y(sum);
                sum += parts[i];
                var upper = y(sum);
                var radius = i == top ? Math.Min(Math.Min(width / 3, bottom - upper), 3) : 0;
                var color = stacked && i < series.Length ? series[i].Int("color") : -1;
                if (!layers.TryGetValue(color, out var path)) layers[color] = path = new PathGeometry();
                var figure = new PathFigure { StartPoint = new Point(left, bottom), IsClosed = true, IsFilled = true };
                figure.Segments.Add(new LineSegment { Point = new Point(left, upper + radius) });
                if (radius > 0) figure.Segments.Add(new QuadraticBezierSegment {
                    Point1 = new Point(left, upper), Point2 = new Point(left + radius, upper) });
                figure.Segments.Add(new LineSegment { Point = new Point(right - radius, upper) });
                if (radius > 0) figure.Segments.Add(new QuadraticBezierSegment {
                    Point1 = new Point(right, upper), Point2 = new Point(right, upper + radius) });
                figure.Segments.Add(new LineSegment { Point = new Point(right, bottom) });
                path.Figures.Add(figure);
            }
        }
        foreach (var (index, path) in layers)
            chart.Children.Add(new ShapePath { Data = path, IsHitTestVisible = false,
                Fill = index < 0 ? accent : SeriesBrush(index) });
    }
}
