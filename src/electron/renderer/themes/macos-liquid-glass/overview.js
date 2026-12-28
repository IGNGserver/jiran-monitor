import { appState, tr } from '../../../../shared-ui/core/viewContext.js';
import { formatNumber, formatCost } from '../../../../shared-ui/core/format.js';
import { dispatchAction } from '../../../../shared-ui/core/presentation.js';
import { memberCards } from '../../../../shared-ui/core/memberChecks.js';

const text = (root, selector) => root.querySelector(selector)?.textContent.trim() || '';
const join = (...parts) => parts.filter(Boolean).join(' · ') || undefined;
const share = bar => bar && Math.max(0, Math.min(1, parseFloat(bar.style.width) / 100)) || 0;
const activityDetails = '.overview-activity .mac-chart-details';
const calendarDetails = '.overview-calendar .mac-chart-details';

// Resolve the same CSS roles as Limits, including the active AppKit palette,
// light-dark(), contrast overrides and the separate text contrast adjustment.
// Pass fractional sRGB channels through to SwiftUI. Rounding before the
// display profile conversion can shift the result on wide-gamut displays.
const roles = {
  ok: '--mac-ok', caution: '--mac-caution', critical: '--mac-critical',
  good: '--good', warn: '--warn', bad: '--bad', muted: '--muted',
  tokens: '--chart-series-1', cost: '--chart-series-4'
};

export function resolvedRGB(css) {
  const srgb = css.match(/^color\(srgb ([^/]+)\)$/);
  const rgb = css.match(/^rgb\(([^)]+)\)$/);
  const values = srgb ? srgb[1].split(/\s+/).map(Number) : rgb?.[1].split(',').map(n => Number(n) / 255);
  if (values?.length !== 3 || !values.every(Number.isFinite)) return null;
  const [red, green, blue] = values.map(n => Math.min(1, Math.max(0, n)));
  return { red, green, blue };
}

function overviewPalette(own) {
  const group = document.createElement('div');
  group.hidden = true;
  const samples = Object.entries(roles).map(([name, token]) => {
    const sample = document.createElement('span');
    sample.style.color = `color(from var(${token}) srgb r g b)`;
    group.append(sample);
    return [name, sample];
  });
  document.body.append(group);
  own(() => group.remove());
  const contrast = matchMedia('(prefers-contrast: more), (forced-colors: active)');
  let key, colors;
  return dark => {
    // Avoid resolving the swatches again on data refresh or resize.
    const next = [dark, contrast.matches, ...['green', 'orange', 'red', 'blue'].map(
      name => document.body.style.getPropertyValue('--mac-native-' + name))].join('|');
    if (next !== key) {
      colors = Object.fromEntries(samples.map(([name, node]) => [name, resolvedRGB(getComputedStyle(node).color)]));
      key = next;
    }
    return colors;
  };
}

function restoreDetails(detail, expanded) {
  if (!detail || detail.open === expanded) return;
  detail.open = expanded;
  // The native calendar is one continuous table. On first transfer show
  // its rows, preserving any months the compact reader already has open.
  if (expanded && !detail.querySelector('details[open]')) {
    for (const month of detail.querySelectorAll('details')) month.open = true;
  }
}

export function projectDays(days, currency) {
  return days.map(day => {
    const amount = value => day.analysisUnknown || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
    const tokens = amount(day.tokens);
    const cost = amount(day.cost);
    return { date: day.date, tokens, cost, tokenText: tokens == null ? '—' : formatNumber(tokens),
      costText: cost == null ? '—' : formatCost(cost, currency) };
  });
}

function reading(row, action) {
  const bar = row.querySelector('.share-meter span');
  const paint = bar || row.querySelector('.swatch');
  const rgb = paint?.style.backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  const color = rgb && '#' + rgb.slice(1).map(n => Number(n).toString(16).padStart(2, '0')).join('');
  const meters = [...row.querySelectorAll('.home-limit-bar')].map(meter => {
    const pool = meter.closest('.home-limit-pool');
    return {
      label: pool?.firstElementChild.textContent.trim() || '', share: share(meter.firstElementChild),
      value: text(pool || row, '.home-limit-val'),
      tone: ['ok', 'warn', 'critical'].find(t => meter.classList.contains('meter-' + t)) || 'unknown',
      stale: meter.classList.contains('meter-stale')
    };
  });
  return {
    name: text(row, '.row-name, .home-limit-name'), value: text(row, '.row-value') || undefined,
    note: join(text(row, '.row-sub, .home-limit-sub'), text(row, '.badge-stack, .badge'), text(row, '.trace-status')),
    detail: text(row, '.row-cost') || undefined, icon: row.querySelector('img.client-icon')?.src.split('/').pop(),
    color, share: bar ? share(bar) : undefined, meters: meters.length ? meters : undefined, action
  };
}

// Only project the localized, visible report. Keep routing, validation,
// period selection and settings writes in the shared workspace.
function project(root, history) {
  const cards = [...root.querySelectorAll('.overview-activity .panel, .overview-breakdowns .panel, .overview-health .panel')];
  if (cards.length !== 5 || root.querySelector('.analysis-filter-panel:not(.hidden), .overview-calendar .page-notice')) return;
  const actions = [];
  const click = node => node ? actions.push(() => { if (node.isConnected) node.click(); }) - 1 : undefined;
  const retry = card => {
    const button = card.querySelector('[data-retry-range], [data-retry-history]');
    return button && { name: button.textContent.trim(), action: click(button) };
  };
  const attention = node => node?.matches('.is-critical') ? 'critical' :
    node?.matches('.home-attention-bar, .overview-alert') ? 'warn' : undefined;
  const panel = card => ({
    title: text(card, '.panel-title'), link: text(card, '.panel-head-action'), meta: text(card, '.panel-meta'),
    action: click(card.querySelector('.panel-head-action')),
    message: text(card, '.history-load-status > span') ||
      text(card, '.home-attention-bar, .empty-inline, .empty-card, .page-notice, [role="status"]'),
    retry: retry(card),
    attention: attention(card.querySelector('.home-attention-bar')),
    rows: [...card.querySelectorAll('.home-interactive-row, .home-limit-card')].map(row => reading(row, click(row)))
  });
  const [activity, tools, models, limits, devices] = cards.map(panel);
  const choice = name => {
    const group = root.querySelector('[data-selection="' + name + '"]');
    if (!group) return;
    const action = actions.length;
    const options = [...group.querySelectorAll('fluent-radio')];
    const values = options.map(option => option.getAttribute('value'));
    for (const value of values) actions.push(() => dispatchAction('setChoice', name, value));
    return { action, label: group.getAttribute('aria-label'), titles: options.map(o => o.closest('label').textContent.trim()),
      selected: values.indexOf(group.getAttribute('value')) };
  };
  const { prefs, locale } = appState();
  const heat = root.querySelector(calendarDetails) ? projectDays(history.heatmap || [], prefs.currency) : [];
  const activityDays = root.querySelector(activityDetails) ? projectDays(history.activity || [], prefs.currency) : [];
  if ([heat, activityDays].some(series => new Set(series.map(day => day.date)).size !== series.length)) return;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const model = {
    hero: [...document.querySelectorAll('#heroStrip:not(.hidden) .hero-card')].map(row => ({
      name: join(text(row, '.hero-scope'), text(row, '.hero-label [data-i18n]')) || text(row, '.hero-label'),
      value: text(row, '.hero-value'), detail: row.querySelector('.hero-value')?.title || undefined,
      note: text(row, '.hero-note:not([hidden])') || undefined
    })),
    filters: [...root.querySelectorAll('.analysis-chips [data-clear-analysis]')].map(button => ({
      name: button.textContent.trim(), detail: button.title || undefined, action: click(button)
    })),
    filterCount: text(root, '.analysis-result-count'),
    notices: [...root.querySelectorAll(':scope > .notice, :scope > .overview-alert, :scope > .page-notice, .analysis-scope-notice')].map(node => ({
      name: node.textContent.trim(), color: attention(node),
      action: click(node.matches('[data-jump-view]') ? node : null)
    })),
    activity, tools, models, limits, devices, days: activityDays, heat,
    summary: text(root, '.overview-primary > .panel .panel-title'), range: text(root, '.overview-calendar .panel-meta'),
    locale, dateLabel: tr('trends.date'), details: tr('trends.dailyDetails'), tokensLabel: tr('stats.tokens'), costLabel: tr('stats.cost'),
    weekdays: Array.from({ length: 7 }, (_, i) => weekday.format(Date.UTC(2023, 0, i + 1))),
    start: heat.length ? new Date(heat[0].date + 'T00:00:00Z').getUTCDay() : 0,
    stats: [...root.querySelectorAll('.home-pill')].map(row => ({
      name: text(row, '.home-pill-label'), value: text(row, '.home-pill-val')
    })),
    window: choice('activeDaysWindow'), metric: choice('heatmapMetric')
  };
  return { model, actions };
}

// The membership document shares the Overview scroll host. Only visible text
// and indices cross IPC. Keep option values and command bindings here.
export function projectMembership(cards, perform) {
  if (!cards.length) return;
  const actions = [];
  const membership = cards.map(({ title, note, hint, result, settings, metrics, rows, buttons }) => ({
    title, note, hint,
    result: result && {
      title: result.title, score: result.score, context: result.context, detail: result.detail, tone: result.tone,
      subjects: result.subjects.map(({ title, value }) => ({ title, value }))
    },
    fields: (settings || []).map(field => {
      const action = actions.length;
      for (const { value } of field.items) actions.push(() => perform(field.id, value));
      return { title: field.title, options: field.items.map(item => item.title),
        selected: field.items.findIndex(item => item.value === field.selected), action };
    }),
    metrics: (metrics || []).map(([title, value]) => ({ title, value })),
    rows: (rows || []).map(({ title, value, sub, warn, verdict }) => ({ title, value, sub, warn, verdict })),
    buttons: (buttons || []).map(({ title, primary, action }) => ({
      title, primary, action: actions.push(() => perform(action)) - 1
    }))
  }));
  return { membership, actions };
}

export function installOverview(bridge, own, history) {
  if (!bridge.setNativeOverview || !bridge.onOverviewAction) return;
  const root = document.getElementById('content');
  const main = root.closest('.main');
  const html = document.documentElement;
  const palette = overviewPalette(own);
  let revision = 0;
  let active = false;
  let suspended = false;
  let dirty = true;
  let report, last;
  let membership = false;
  function releaseDocument() {
    main.removeAttribute('data-native-overview');
    main.removeAttribute('data-native-membership');
    main.style.removeProperty('--mac-member-height');
  }
  function clear() {
    if (active || suspended) bridge.setNativeOverview(null);
    if (active) releaseDocument();
    suspended = active = false;
    report = last = undefined;
    dirty = true;
  }
  function suspend() {
    if (!active) return;
    const state = bridge.setNativeOverview({ suspend: true });
    active = false;
    suspended = true;
    last = undefined;
    releaseDocument();
    if (Number.isFinite(state?.offset)) {
      // Restore document height before setting the offset. Otherwise the
      // closed tables clamp the reading position at the bottom of the card.
      restoreDetails(root.querySelector(activityDetails), state.activityExpanded);
      restoreDetails(root.querySelector(calendarDetails), state.calendarExpanded);
      main.scrollTop = state.offset;
    }
  }
  own(clear);
  own(bridge.onOverviewAction((id, index) => {
    if (!active || id !== revision || !Number.isInteger(index)) return;
    if (membership && !root.querySelector('.member-workspace')) return;
    report.actions[index]?.();
  }));
  return {
    get active() { return active; },
    invalidate() { dirty = true; },
    sync(available, reduce, revealMemberResult = false) {
      const member = root.querySelector('#usage-tabpanel .member-workspace');
      if (!member && !root.querySelector('.overview-workspace')) return clear();
      if (membership !== !!member) {
        clear();
        membership = !!member;
      }
      if (!member && (!main.closest('.mac-workspace') || window.innerWidth <= 860)) {
        suspend();
        return clear();
      }
      if (main.inert || !available() || member?.matches(':focus-within')) return suspend();
      const viewport = main.getBoundingClientRect();
      const bounds = member ? member.getBoundingClientRect() : viewport;
      // Extend into the panel padding so the glass bezels and the scroll
      // bar fit without indenting the text or covering the right column.
      const x = member ? bounds.x - 6 : bounds.x;
      const width = member ? bounds.width + 16 : bounds.width;
      const y = member ? bounds.y + main.scrollTop : bounds.y;
      const height = member ? Math.floor(Math.min(innerHeight, viewport.bottom) - y - 18) : bounds.height;
      if (member && (height < 180 || width < 320 || x < 0 || x + width > innerWidth || y < viewport.top)) {
        suspend();
        return clear();
      }
      // A resize can arrive between menu tracking and delivery of the
      // selection. The same mounted document still owns those commands.
      const keepActions = member && active && !dirty;
      if (dirty) report = member
        ? projectMembership(memberCards(appState()), (...args) => dispatchAction('member', ...args))
        : project(root, history);
      if (!report) {
        suspend();
        return clear();
      }
      dirty = false;
      const dark = html.dataset.theme === 'dark';
      const request = member ? { x, y, width, height, gutter: 0, dark, reduce, membership: report.membership }
        : { x, y, width, height, gutter: parseFloat(getComputedStyle(main).paddingLeft),
          dark, reduce, model: { ...report.model, colors: palette(dark) } };
      const key = JSON.stringify(request);
      if (last === key && !revealMemberResult) return;
      const initial = active || suspended ? undefined : {
        initialOffset: Math.max(0, main.scrollTop),
        activityExpanded: !!root.querySelector(activityDetails)?.open,
        calendarExpanded: !!root.querySelector(calendarDetails)?.open
      };
      if (!keepActions) revision++;
      active = bridge.setNativeOverview({ ...request, ...initial, revision, revealMemberResult }) === true;
      suspended = false;
      last = key;
      if (!active) return releaseDocument();
      if (member) {
        main.style.setProperty('--mac-member-height', height + 'px');
        main.scrollTop = 0;
        main.setAttribute('data-native-membership', '');
      } else main.setAttribute('data-native-overview', '');
    }
  };
}
