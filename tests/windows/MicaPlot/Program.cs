using Jiran.Mica;

static void Check(bool ok, string description)
{
    if (!ok) throw new InvalidOperationException(description);
}

var start = new DateOnly(2024, 1, 1);
PlotPoint Day(int offset, double? value)
{
    var date = start.AddDays(offset);
    return new(date, date, value, value.HasValue ? [value.Value * .25, value.Value * .75] : [], "");
}

var days = Enumerable.Range(0, 366).Select(i => Day(i, i + 1)).ToArray();
var total = days.Sum(d => d.Value);
var (daily, unit) = PlotPoint.Group(days[..7], 100);
Check(unit == "day" && daily.Length == 7, "Short series retain daily readings");
foreach (var (width, expected) in new[] { (700, "week"), (200, "month") })
{
    var (points, grain) = PlotPoint.Group(days, width);
    Check(grain == expected, "Aggregation follows available width");
    Check(points.Sum(p => p.Value) == total && points.Sum(p => p.Parts[0]) == total / 4, "Total and parts conserved");
    Check(!points.Any(p => p.Partial), "First and last periods clipped to reporting window");
    if (grain == "week")
    {
        Check(points.Length == 53 && points.All(p => p.Start.DayOfWeek == DayOfWeek.Monday), "Monday boundary");
        Check(points[^1].End == new DateOnly(2024, 12, 31), "Short final week");
    }
    else Check(points.Length == 12 && points[1].End.Day == 29, "Calendar months include leap days");
}

var (sparse, _) = PlotPoint.Group([Day(6, 0), Day(7, null), Day(14, 4), Day(16, 8)], 40);
Check(sparse.Length == 3 && sparse[0].Value == 0 && sparse[1].Value == null, "Zero differs from missing");
Check(sparse[2].Partial && sparse[2].Value == 12, "Unobserved date flags partial coverage");
Check(PlotPoint.TickStep(0) > 0 && PlotPoint.TickStep(.005) < .005, "Valid empty and fractional scales");
Console.WriteLine("Mica calendar and scale checks passed");
