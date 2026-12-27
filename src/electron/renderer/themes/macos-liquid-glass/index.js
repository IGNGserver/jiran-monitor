import { isRangeScopeSelection } from '../../../../shared-ui/core/dateRanges.js';
import { appState, tr } from '../../../../shared-ui/core/viewContext.js';
import { dispatchAction } from '../../../../shared-ui/core/presentation.js';
import { installListNavigation } from '../../platform/listNavigation.js';
import { reportedCosts } from '../../platform/modelCosts.js';
import { installMacWorkspace, installMacSidebarFooter } from '../../platform/macos/workspace.js';
import { installMacPanels } from '../../platform/macos/macosPanels.js';
import { installMacPopups } from '../../platform/macos/macosPopups.js';
import { commitContent, revealSection, installMacMotion } from '../../platform/macos/macosMotion.js';
import { modelControls } from '../../platform/macos/controls.js';
import { renderDeviceTools } from './deviceTools.js';
import { installOverview } from './overview.js';
import { chartDetails } from './chartDetails.js';
import { observeLiquidGlassSidebar } from './sidebar.js';

const controls = {};
const historyDays = {};
let readingPage;
let usageLocation;
let fingerprintPage;

// The calendar leaves prefs.period unchanged. Match the same reporting
// window for both a detail's return target and an expanded list row.
function usageScope(prefs) {
  const { customRange } = appState();
  const period = isRangeScopeSelection({ period: prefs.period, customRange })
    ? [customRange.kind, customRange.from, customRange.to] : prefs.period;
  return [period, prefs.deviceFilter || '', prefs.analysisClient || '', prefs.analysisProject || '', prefs.analysisModel || ''];
}

// Prepare the detached template so there is just one Back action throughout
// reconciliation. The selected record has its own metrics below its title.
function prepareDetail(fragment) {
  const back = fragment.querySelector('.usage-tabpanel .model-detail-back');
  const header = back && fragment.querySelector('.usage-header-bar');
  if (!header) return;
  const label = tr('usage.backToList', { list: back.textContent.trim() });
  back.setAttribute('aria-label', label);
  back.title = label;
  back.setAttribute('aria-keyshortcuts', 'Meta+[');
  header.prepend(back);
  const heading = fragment.querySelector('.model-detail-header h2, .session-detail-heading h2');
  if (heading) {
    heading.tabIndex = -1;
    heading.id = 'usage-detail-title';
    fragment.querySelector('.usage-tabpanel > .usage-metric-strip')?.remove();
  }
}

// Detail pages replace the list within a tab. Save only its reading state,
// never the discarded DOM, open popovers or the contents of an editor.
function readingSnapshot(root, prefs, snapshot) {
  const previous = usageLocation;
  usageLocation = undefined;
  const lastFingerprintPage = fingerprintPage;
  fingerprintPage = undefined;
  if (prefs.view === 'usage' && prefs.usageTab === 'fingerprints') {
    const sheet = root.querySelector('[data-model-fingerprint-sheet]');
    const section = root.querySelector('[data-model-fingerprints], .member-workspace, [data-fp-unavailable]');
    if (!section) return;
    fingerprintPage = sheet ? 'editor' : section.dataset.fpTabActive || section.className;
    if (!snapshot.quiet && fingerprintPage !== lastFingerprintPage) {
      return { ...snapshot, mainScrollTop: 0, scrollRegions: [], openDetails: [] };
    }
    return;
  }
  // When the picker stays in view, expose the new detail heading without
  // scrolling the user past it to the metrics. Compact navigation owns Back.
  if (prefs.view === 'devices' || (prefs.view === 'usage' && prefs.usageTab === 'tools')) {
    const kind = prefs.view === 'devices' ? 'device' : 'tool';
    const key = kind === 'device' ? prefs.selectedDeviceId : prefs.selectedToolId;
    usageLocation = { kind, key };
    if (snapshot.quiet || previous?.kind !== kind || previous.key === key || !key || !snapshot.mainScrollTop) return;
    const list = root.querySelector('.tools-layout, .devices-layout');
    const main = list?.closest('.mac-workspace .main');
    const header = root.querySelector('.usage-header-bar');
    if (!main || list.firstElementChild.offsetHeight + (header?.offsetHeight || 0) + 24 > main.clientHeight) return;
    const top = main.getBoundingClientRect().top + (header?.offsetHeight || 0) + 10;
    const offset = main.scrollTop + list.getBoundingClientRect().top - top;
    return { ...snapshot, mainScrollTop: Math.min(snapshot.mainScrollTop, Math.max(0, offset)) };
  }
  if (prefs.view !== 'usage') return;
  const kind = prefs.usageTab === 'models' ? 'model' : prefs.usageTab === 'sessions' ? 'session' : null;
  if (!kind || !root.querySelector('.usage-tabpanel')) return;
  const key = (kind === 'model' ? prefs.selectedModelId : prefs.selectedSessionId) || '';
  const back = key && root.querySelector(`[data-close-${kind}]`);
  const scope = JSON.stringify(usageScope(prefs));
  const here = { kind, key, scope };
  usageLocation = here;
  if (back) back.id = 'usage-back-' + kind;
  if (previous?.kind !== kind) return;
  if (key === previous.key) {
    if (scope === previous.scope) here.list = previous.list;
    return;
  }
  const top = { ...snapshot, mainScrollTop: 0, openDetails: [], scrollRegions: [] };
  if (back) {
    if (!previous.key && scope === previous.scope) {
      const { mainScrollTop, openDetails, scrollRegions } = snapshot;
      here.list = { mainScrollTop, openDetails, scrollRegions };
    }
    // Focus the record title so keyboard ownership of Back can pass to AppKit.
    const heading = root.querySelector('#usage-detail-title');
    return { ...top, active: { kind: 'id', id: heading?.id || back.id } };
  }
  if (key) return;
  const attribute = 'data-select-' + kind;
  const opener = previous.list && scope === previous.scope
    && root.querySelector(`[${attribute}="${CSS.escape(previous.key)}"]`);
  if (!opener) return { ...top, active: { kind: 'id', id: kind === 'model' ? 'modelSearch' : 'sessionsSearch' } };
  // A live update may have moved the row. Reveal it only after disclosure
  // and scroll restoration, and never chase a subsequent navigation.
  queueMicrotask(() => {
    if (usageLocation === here && document.activeElement === opener) {
      opener.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  });
  return { ...snapshot, ...previous.list, active: { kind: 'data', attribute, value: previous.key } };
}

// Keep the amount inside the device's selection target at every width.
// Only the separate management menu should need a second focus stop.
function prepareDevices(fragment) {
  const list = fragment.querySelector('.device-list');
  if (!list) return;
  const meta = list.parentElement.querySelector('.panel-head .panel-meta');
  if (meta) meta.textContent = [tr('stats.tokens'), tr('stats.cost')].join(' · ');
  for (const row of list.children) {
    const button = row.querySelector('.device-row-select');
    const actions = row.querySelector('.device-row-actions');
    if (!button || !actions) continue;
    const usage = actions.querySelector('.device-row-usage');
    const seen = actions.querySelector('.device-row-last-seen');
    if (usage) button.append(usage);
    if (seen) button.querySelector('.device-row-description').append(seen);
    if (!actions.childElementCount) actions.remove();
  }
}

let syncImmediate = null;

// SF-Symbol-inspired monochrome wireframe glyphs for the macOS secondary
// settings menu (rendered at 16px in system accent to step down cleanly from
// the 18px primary Liquid Glass sidebar icons).
const SETTINGS_NAV_ICONS = Object.freeze({
  display: '<rect x="3" y="4.5" width="18" height="12.5" rx="2"/><path d="M9 20h6M12 17v3"/>',
  behaviour: '<path d="M4 7h4M12 7h8M4 12h10M18 12h2M4 17h6M14 17h6"/><circle cx="10" cy="7" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="12" cy="17" r="2"/>',
  connection: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.75" ry="8.5"/><path d="M3.9 9.5h16.2M3.9 14.5h16.2"/>',
  accounts: '<circle cx="12" cy="8" r="3"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  consumption: '<path d="M5 7h14M5 12h14M5 17h8"/><path d="M17 16v4M15 18h4"/>',
  preferences: '<path d="M4 7h4M12 7h8M4 12h10M18 12h2M4 17h6M14 17h6"/><circle cx="10" cy="7" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="12" cy="17" r="2"/>',
  advanced: '<path d="m14.7 6.3 3-3a4 4 0 0 0 1.1 4.9l-6.4 6.4-2-2 6.4-6.4a4 4 0 0 0-4.9-1.1z"/><path d="m11.4 13.6-6.7 6.7a1.4 1.4 0 0 1-2-2l6.7-6.7"/>'
});

function decorateSettingsNav(nav) {
  if (!nav) return;
  for (const link of nav.querySelectorAll('.settings-section-link')) {
    if (link.querySelector('.settings-section-ico')) continue;
    const key = link.dataset.settingsNav || '';
    const paths = SETTINGS_NAV_ICONS[key] || SETTINGS_NAV_ICONS.preferences;
    const labelText = link.textContent || '';
    const ico = document.createElement('span');
    ico.className = 'settings-section-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.innerHTML = `<svg class="ui-icon" data-icon-name="settings-${key}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
    const label = document.createElement('span');
    label.className = 'settings-section-label';
    label.textContent = labelText;
    link.replaceChildren(ico, label);
  }
}

export const presentation = {
  reportedCosts,
  preserveHistoryGaps: true,
  chartDetails(kind, daily, ...args) {
    if (appState().prefs.view === 'overview') {
      historyDays[kind] = daily;
      // Keep Date / Tokens / Cost in the same order as both SwiftUI tables,
      // including when the calendar is colored by cost.
      if (kind === 'heatmap') return chartDetails(kind, daily, 'tokens');
    }
    return chartDetails(kind, daily, ...args);
  },
  remainingLabel: percent => tr('limits.remainingPercent', { percent }),
  quotaLines(summary, resetLabel) {
    return [!summary.duplicate && summary.provider, summary.detail, summary.reset && resetLabel(summary.reset)];
  },
  compactDrawer: () => true,
  compactLayout: true,
  restoreSettingsHeading: () => true,
  readingSnapshot,
  // Refresh restores expansion by row key and focus by control ID.
  // Device health is live and independent of the usage filters.
  disclosureKey(kind, key) {
    if (!key) return '';
    const identity = [kind, key];
    if (kind !== 'device-status') identity.push(usageScope(appState().prefs));
    return 'disclosure-' + encodeURIComponent(JSON.stringify(identity));
  },
  readingScroll(view, usageTab, quiet) {
    // Usage commits its tab preference before routing. Compare the pages
    // actually rendered, and let only same-page hydration finish a retry.
    const tab = view === 'usage' ? usageTab : null;
    const reset = readingPage && (view !== readingPage.view || tab !== readingPage.tab);
    if (!readingPage || reset || !quiet) readingPage = { view, tab };
    const page = readingPage;
    return { reset, isCurrent: () => page === readingPage };
  },
  views: {
    overview(_model, renderDefault) {
      return renderDefault({ groupActivity: true });
    },
    limits(_model, renderDefault) {
      return renderDefault({ filterFirst: true });
    },
    devices(_model, renderDefault) {
      return renderDefault({ renderToolList: renderDeviceTools, showDeviceModels: false, reportedCosts });
    }
  },
  controls: { periods: model => { controls.periods = model; } },
  renderReading({ root, view, quiet }) {
    root.dispatchEvent(new CustomEvent('workspace-rendered', { detail: { view, quiet } }));
    return true;
  },
  afterRender: meta => syncImmediate?.(meta),
  decorateSettingsNav,
  commitContent(root, html, meta) {
    const detail = meta.view === 'usage' && (meta.tab === 'models' || meta.tab === 'sessions');
    const prepare = meta.view === 'devices' ? prepareDevices : detail ? prepareDetail : undefined;
    commitContent(root, html, meta, prepare);
    if (meta.view === 'usage' && meta.tab === 'fingerprints') {
      // Editors occupy the Usage panel. Do not leave a second
      // set of focusable actions or a paid Run button behind the editor.
      const editor = root.querySelector('[data-model-fingerprint-sheet-host]');
      if (editor) editor.parentElement.replaceChildren(editor);
    }
  },
  revealSection, filters: 'popover', rangeFocus: 'invoker', enterView: false, animateDisclosure: false,
  modelControls, searchIcon: true, suggestions: true, containCompareBar: true
};

export function mount({ bridge, transport, own }) {
  document.documentElement.setAttribute('data-system-scrollbars', '');
  own(() => document.documentElement.removeAttribute('data-system-scrollbars'));
  own(installListNavigation());
  // A rail click can occur between a clamped refresh and its next-frame
  // retry. Retire that scroll request even for a quick A → B → A switch.
  installMacWorkspace(() => { readingPage = { view: 'settings', tab: null }; });
  installMacSidebarFooter();
  const cancelEditor = event => {
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
    const sheet = document.querySelector('[data-model-fingerprint-sheet]');
    if (!sheet?.getClientRects().length || document.querySelector(':popover-open, dialog[open], .nav-open') ||
        [...document.querySelectorAll('[aria-modal="true"]')].some(dialog => dialog.getClientRects().length)) return;
    event.preventDefault();
    dispatchAction('fingerprints', 'close-sheet');
  };
  document.addEventListener('keydown', cancelEditor);
  own(() => document.removeEventListener('keydown', cancelEditor));
  installMacMotion();
  const showFilter = installMacPanels(bridge, { nativeOverlays: true, own });
  own(installMacPopups(bridge));
  controls.overview = installOverview(bridge, own, historyDays);
  const report = observeLiquidGlassSidebar(bridge, own, showFilter, controls, transport.prefs);
  syncImmediate = meta => report.syncToolbarImmediate(meta);
  own(() => { syncImmediate = null; });
  const ready = report();
  own(bridge.onSettingsPush?.(() => { void report(); }));

  const afterRender = () => report(true);
  afterRender.ready = ready;
  afterRender.syncToolbar = () => report.syncToolbar(true);
  return afterRender;
}
