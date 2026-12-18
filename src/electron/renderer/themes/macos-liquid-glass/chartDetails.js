import { appState, escapeHtml, tr, viewHelper } from '../../../../shared-ui/core/viewContext.js';
import { formatCost, formatNumber } from '../../../../shared-ui/core/format.js';

// Keep the plotted days, including gaps, and use the same ranked series as
// the chart. No pointer tracking, extra scroll region or tab stop per day.
export function chartDetails(kind, daily, metric, totals, series) {
  const { prefs } = appState();
  const context = kind === 'trend' ? 'nav.trends' : kind === 'heatmap' ? 'home.summary'
    : prefs.view === 'usage' ? 'analysis.modelTrend' : 'home.activity';
  const label = escapeHtml(tr('trends.dailyDetails'));
  const title = escapeHtml(tr(context)) + ' · ' + label;
  const key = 'mac-daily-' + encodeURIComponent(JSON.stringify([
    kind, prefs.view, prefs.view === 'usage' ? prefs.selectedModelId : '', prefs.deviceFilter || ''
  ]));
  const time = metric === 'activeTime';
  const secondary = kind !== 'trend' && tr(metric === 'cost' ? 'stats.tokens' : 'stats.cost');
  const heading = tr(time ? 'home.activeTime' : metric === 'cost' ? 'stats.cost' : 'stats.tokens');
  const currency = prefs.currency;
  const groups = new Map();
  for (let i = daily.length - 1; i >= 0; i--) {
    const day = daily[i];
    const date = String(day.date || '');
    const month = daily.length > 31 ? date.slice(0, 7) : '';
    if (!groups.has(month)) groups.set(month, []);
    const amount = totals ? totals[i] : day[metric];
    const value = day.analysisUnknown || amount == null || !Number.isFinite(Number(amount)) ? '—'
      : time ? viewHelper('formatDuration')(amount)
        : metric === 'cost' ? formatCost(amount, currency) : formatNumber(amount);
    const lines = series?.[i];
    const breakdown = lines?.length && !day.analysisUnknown
      ? '<small>' + lines.map(escapeHtml).join(' · ') + '</small>' : '';
    const other = !secondary || day.analysisUnknown ? '—' : metric === 'cost'
      ? (day.tokens == null ? '—' : formatNumber(day.tokens))
      : (day.cost == null ? '—' : formatCost(day.cost, currency));
    groups.get(month).push('<tr><th scope="row">' + escapeHtml(date) + '</th><td>'
      + escapeHtml(value) + breakdown + '</td>' + (secondary ? '<td>' + escapeHtml(other) + '</td>' : '') + '</tr>');
  }

  const tables = [...groups].map(([month, rows]) => {
    const table = '<table aria-label="' + title + '"><thead><tr><th scope="col">' + escapeHtml(tr('trends.date'))
      + '</th><th scope="col">' + escapeHtml(heading) + '</th>'
      + (secondary ? '<th scope="col">' + escapeHtml(secondary) + '</th>' : '')
      + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
    if (!month) return table;
    const id = key + '-' + encodeURIComponent(month);
    return '<details data-row-key="' + id + '"><summary id="' + id + '">' + escapeHtml(month) + '</summary>' + table + '</details>';
  });
  return '<details class="mac-chart-details" data-row-key="' + key + '"><summary id="' + key
    + '" aria-label="' + title + '">' + label + '</summary>' + tables.join('') + '</details>';
}
