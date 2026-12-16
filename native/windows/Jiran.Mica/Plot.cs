using System.Globalization;
using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Shapes;
using System.Text.Json.Nodes;
using Windows.Foundation;
using Windows.System;
using Windows.UI.ViewManagement;

namespace Jiran.Mica;

public sealed partial class Workspace
{
    private readonly UISettings colors = new();
    private readonly AccessibilitySettings accessibility = new();

    private bool DarkPlot => EffectiveTheme == ElementTheme.Dark;

    private SolidColorBrush SeriesBrush(int index)
    {
        if (accessibility.HighContrast) return new(colors.GetColorValue(UIColorType.Foreground));
        bool dark = DarkPlot;
        if (index == 0) return new(colors.GetColorValue(dark ? UIColorType.AccentLight2 : UIColorType.AccentDark1));
        // Distinct categorical swatches. The last, neutral slot is reserved for Other.
        int[] palette = dark
            ? [0, 0x55D6BE, 0xF5AE61, 0xC4A0FF, 0xFF91AD, 0xB4D873, 0xFFC95D, 0x91A6FF, 0xA7A7A7]
            : [0, 0x008272, 0xC25700, 0x8055BE, 0xC23968, 0x4C821C, 0xA47600, 0x4759B9, 0x737373];
        var rgb = palette[index];
        return new(Windows.UI.Color.FromArgb(255, (byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb));
    }

    private static PlotPoint[] ReadPoints(JsonObject card)
    {
        var result = new List<PlotPoint>();
        foreach (var row in card.Rows("points"))
        {
            if (!DateOnly.TryParseExact(row.Text("title"), "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out var date)) continue;
            var parts = row["parts"]?.AsArray().Select(v => v!.GetValue<double>()).ToArray() ?? [];
            result.Add(new(date, date, row["value"]?.GetValue<double>(), parts, row.Text("label")));
        }
        return result.OrderBy(p => p.Start).ToArray();
    }

    private FrameworkElement Plot(JsonObject card)
    {
        var days = ReadPoints(card);
        if (days.Length == 0) return Label(card.Text("empty"));
        var changes = card.Rows("points").Where(row => row.Text("event") != "")
            .Select(row => (Day: row.Text("title"), Text: row.Text("event"))).ToArray();
        var heat = card.Flag("heat");
        var line = card.Flag("line");
        var spec = card["plot"]?.DeepClone();
        var name = card.Text("title");
        var series = spec.Rows("series").ToArray();
        var accent = SeriesBrush(spec.Int("color"));
        var highContrast = accessibility.HighContrast;
        var foreground = new SolidColorBrush(highContrast ? colors.GetColorValue(UIColorType.Foreground)
            : DarkPlot ? Colors.White : Colors.Black);
        var surface = new SolidColorBrush(highContrast ? colors.GetColorValue(UIColorType.Background)
            : DarkPlot ? Windows.UI.Color.FromArgb(255, 44, 44, 44) : Colors.White);
        var chart = new Canvas {
            Height = heat ? 148 : line ? 194 : 222, Background = new SolidColorBrush(Colors.Transparent),
            IsTabStop = true, UseSystemFocusVisuals = true
        };
        AutomationProperties.SetAutomationId(chart, "historyPlot");
        var guide = new Line { Stroke = foreground, Opacity = 0.4, IsHitTestVisible = false };
        var marker = new Ellipse { Width = 10, Height = 10, Fill = surface, Stroke = accent, StrokeThickness = 2.5 };
        var readout = Label("", "Caption");
        readout.Foreground = foreground;
        var tip = new Border {
            Child = readout, Background = surface, BorderBrush = foreground, BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(6), Padding = new Thickness(9, 6, 9, 6), IsHitTestVisible = false
        };
        var hits = new List<(double X, double Y, string Text)>();
        int selected = -1;
        double height = chart.Height - 32;
        void Hide()
        {
            guide.Visibility = marker.Visibility = tip.Visibility = Visibility.Collapsed;
            selected = -1;
        }
        void Show(int index)
        {
            if (index < 0 || index >= hits.Count || index == selected) return;
            selected = index;
            var (x, y, text) = hits[index];
            readout.Text = text;
            AutomationProperties.SetName(chart, name + " · " + text);
            guide.X1 = guide.X2 = x;
            guide.Y1 = 8;
            guide.Y2 = height;
            guide.Visibility = VisibilityFor(!heat);
            marker.Visibility = VisibilityFor((line || heat) && !double.IsNaN(y));
            Canvas.SetLeft(marker, x - 5);
            Canvas.SetTop(marker, double.IsNaN(y) ? 0 : y - 5);
            tip.MaxWidth = Math.Max(1, chart.ActualWidth - 8);
            tip.Visibility = Visibility.Visible;
            tip.Measure(new Size(tip.MaxWidth, double.PositiveInfinity));
            Canvas.SetLeft(tip, Math.Clamp(x + tip.DesiredSize.Width + 16 <= chart.ActualWidth
                ? x + 12 : x - tip.DesiredSize.Width - 12, 0, Math.Max(0, chart.ActualWidth - tip.DesiredSize.Width)));
            Canvas.SetTop(tip, 4);
        }
        chart.PointerMoved += (_, e) =>
        {
            var p = e.GetCurrentPoint(chart).Position;
            if (p.Y > height + 5) { Hide(); return; }
            int nearest = -1;
            double distance = double.MaxValue;
            for (int i = 0; i < hits.Count; i++)
            {
                double d = Math.Abs(p.X - hits[i].X) + (heat ? Math.Abs(p.Y - hits[i].Y) : 0);
                if (d < distance) { nearest = i; distance = d; }
            }
            if (distance > (heat ? 20 : 54)) Hide();
            else Show(nearest);
        };
        chart.PointerExited += (_, _) => Hide();
        chart.GotFocus += (_, _) => Show(hits.Count - 1);
        chart.LostFocus += (_, _) => Hide();
        chart.KeyDown += (_, e) =>
        {
            if (hits.Count == 0) return;
            switch (e.Key)
            {
                case VirtualKey.Left: Show(Math.Max(0, selected - 1)); break;
                case VirtualKey.Right: Show(Math.Min(hits.Count - 1, selected + 1)); break;
                case VirtualKey.Home: Show(0); break;
                case VirtualKey.End: Show(hits.Count - 1); break;
                case VirtualKey.Escape: Hide(); break;
                default: return;
            }
            e.Handled = true;
        };
        chart.SizeChanged += (_, e) =>
        {
            var width = e.NewSize.Width;
            chart.Children.Clear();
            hits.Clear();
            if (width < 80) return;
            Hide();
            void Place(FrameworkElement element, double x, double y)
            {
                Canvas.SetLeft(element, x);
                Canvas.SetTop(element, y);
                chart.Children.Add(element);
            }
            TextBlock Caption(string text)
            {
                var label = Label(text, "Caption");
                label.TextWrapping = TextWrapping.NoWrap;
                label.Foreground = foreground;
                label.Opacity = highContrast ? 1 : 0.72;
                label.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
                return label;
            }
            var first = days[0].Start;
            int span = days[^1].End.DayNumber - first.DayNumber + 1;
            var (points, unit) = heat || line ? (days, "") : PlotPoint.Group(days, width - 72);
            var ceiling = points.Max(p => p.Maximum);
            double interval = PlotPoint.TickStep(ceiling);
            if (spec.Text("metric") is "" or "tokens") interval = Math.Ceiling(interval);
            int steps = Math.Max(1, (int)Math.Ceiling(ceiling / interval));
            double max = steps * interval;
            double left = 0, right = width;
            if (!heat)
            {
                var labels = Enumerable.Range(0, steps + 1).Select(i => Caption(PlotValue(i * interval, spec, true))).ToArray();
                left = labels.Max(l => l.DesiredSize.Width) + 10;
                right = width - 9;
                if (right <= left + 10) return;
                for (int i = 0; i <= steps; i++)
                {
                    var y = height - (height - 12) * i / steps;
                    var size = labels[i].DesiredSize;
                    Place(labels[i], left - size.Width - 9, y - size.Height / 2);
                    chart.Children.Add(new Line { X1 = left, Y1 = y, X2 = right, Y2 = y, Stroke = foreground,
                        Opacity = highContrast ? 0.6 : i == 0 ? 0.25 : 0.12 });
                }
            }

            var spanWidth = right - left;
            double X(PlotPoint point)
            {
                var offset = point.Start.DayNumber - first.DayNumber;
                if (heat) return (offset / 7 + 0.5) * width / Math.Ceiling(span / 7d);
                if (line) return left + spanWidth * (span == 1 ? 0.5 : (double)offset / (span - 1));
                return left + spanWidth * (offset + (point.End.DayNumber - point.Start.DayNumber + 1) / 2d) / span;
            }
            double Y(double value) => height - value / max * (height - 12);
            if (heat)
            {
                double step = width / Math.Ceiling(span / 7d);
                double size = Math.Clamp(step - 2, 1, 15);
                foreach (var point in points)
                {
                    var y = (point.Start.DayNumber - first.DayNumber) % 7 * 16.5 + 9;
                    if (point.Value is double v)
                        Place(new Rectangle { Width = size, Height = 14, RadiusX = 2, RadiusY = 2,
                            Fill = accent, Opacity = 0.12 + 0.88 * Math.Sqrt(Math.Clamp(v / max, 0, 1)) }, X(point) - size / 2, y - 7);
                    hits.Add((X(point), y, PlotTip(point, spec, series)));
                }
            }
            else
            {
                if (line) DrawLine(chart, points, X, Y, accent, surface, highContrast);
                else DrawBars(chart, points, X, Y, spanWidth / span, series, accent);
                foreach (var point in points)
                {
                    var text = PlotTip(point, spec, series);
                    var change = changes.FirstOrDefault(e =>
                        string.CompareOrdinal(e.Day, point.Start.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)) >= 0 &&
                        string.CompareOrdinal(e.Day, point.End.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)) <= 0);
                    if (change.Text != null)
                    {
                        text += " · " + change.Text;
                        var badge = new Rectangle { Width = 7, Height = 7, Fill = SeriesBrush(2),
                            RenderTransform = new RotateTransform { Angle = 45, CenterX = 3.5, CenterY = 3.5 } };
                        Place(badge, X(point) - 3.5, 3);
                    }
                    hits.Add((X(point), point.Value is double v ? Y(v) : double.NaN, text));
                }
            }
            // Before the first layout pass a detached TextBlock can report zero.
            double TextWidth(TextBlock label) => Math.Max(label.DesiredSize.Width,
                label.FontSize * colors.TextScaleFactor * label.Text.Length * 0.62);
            // Measure the actual WinUI glyphs (including text scaling) before
            // accepting an intermediate tick. Endpoints take priority.
            double start = 0;
            if (unit != "")
            {
                var label = Caption(spec.Text(unit));
                Place(label, 0, height + 9);
                start = Math.Max(TextWidth(label), 32) + 10;
            }
            var format = span > 330 ? (width < 400 ? "yy/MM" : "yyyy/MM") : first.Year == days[^1].End.Year ? "MM/dd" : "yy/MM/dd";
            double end = width;
            var lastDate = days[^1].End;
            string DateLabel(DateOnly date) => date.ToString(format, CultureInfo.InvariantCulture);
            var last = Caption(DateLabel(lastDate));
            if (TextWidth(last) + start < width)
            {
                end = Math.Clamp(X(points[^1]) - TextWidth(last) / 2, start, width - TextWidth(last));
                last.Width = TextWidth(last);
                last.TextAlignment = TextAlignment.Center;
                Place(last, end, height + 9);
            }
            var count = Math.Clamp((int)(spanWidth / (TextWidth(last) + 20)), 1, 6);
            var every = Math.Max(1, (int)Math.Round((points.Length - 1d) / count));
            string previous = "";
            for (int i = 0; i < points.Length; i += every)
            {
                var text = DateLabel(points[i].Start);
                if (previous == text || text == last.Text) continue;
                var label = Caption(text);
                double x = Math.Max(i == 0 ? start : 0, X(points[i]) - TextWidth(label) / 2);
                if (x < start || x + TextWidth(label) + 10 > end) continue;
                label.Width = TextWidth(label);
                label.TextAlignment = TextAlignment.Center;
                Place(label, x, height + 9);
                start = x + TextWidth(label) + 12;
                previous = text;
            }
            chart.Children.Add(guide);
            chart.Children.Add(marker);
            chart.Children.Add(tip);
            if (chart.FocusState == FocusState.Keyboard) Show(hits.Count - 1);
            AutomationProperties.SetName(chart, name + " · " + hits[^1].Text);
        };
        return chart;
    }
}
