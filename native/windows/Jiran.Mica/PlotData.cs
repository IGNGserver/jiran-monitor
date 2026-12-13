namespace Jiran.Mica;

// Calendar days are already in the reporting time zone. Never reinterpret them
// as instants in the Windows session's time zone.
internal sealed record PlotPoint(DateOnly Start, DateOnly End, double? Value, double[] Parts,
    string Label, bool Partial = false)
{
    internal static (PlotPoint[] Points, string Unit) Group(PlotPoint[] days, double width)
    {
        if (days.Length == 0) return (days, "day");
        int span = days[^1].End.DayNumber - days[0].Start.DayNumber + 1;
        if (days.Length == 1 || span * 5 <= width) return (days, "day");
        bool weekly = span * 5 <= width * 7;
        DateOnly First(DateOnly date) => weekly
            ? date.AddDays(-(((int)date.DayOfWeek + 6) % 7))
            : new DateOnly(date.Year, date.Month, 1);
        var points = new List<PlotPoint>();
        foreach (var group in days.GroupBy(d => First(d.Start)))
        {
            var start = group.Key < days[0].Start ? days[0].Start : group.Key;
            var length = weekly ? 7 : DateTime.DaysInMonth(group.Key.Year, group.Key.Month);
            var end = group.Key.AddDays(Math.Min(length - 1, days[^1].End.DayNumber - group.Key.DayNumber));
            var known = group.Where(d => d.Value.HasValue).ToArray();
            var parts = new double[known.Length == 0 ? 0 : known.Max(d => d.Parts.Length)];
            foreach (var day in known)
                for (int i = 0; i < day.Parts.Length; i++) parts[i] += day.Parts[i];
            points.Add(new(start, end, known.Length == 0 ? null : known.Sum(d => d.Value), parts,
                "", known.Length < end.DayNumber - start.DayNumber + 1));
        }
        return (points.ToArray(), weekly ? "week" : "month");
    }

    internal double Maximum => Math.Max(Value ?? 0, Parts.Sum());

    internal static double TickStep(double max)
    {
        if (max <= 0) return 1;
        double scale = Math.Pow(10, Math.Floor(Math.Log10(max / 3)));
        return scale * ((max / (3 * scale)) switch { <= 1 => 1, <= 2 => 2, <= 2.5 => 2.5, <= 5 => 5, _ => 10 });
    }
}
