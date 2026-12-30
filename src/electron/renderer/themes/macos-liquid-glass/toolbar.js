import { installWorkspaceControls } from './workspaceControls.js';
import { dispatchAction } from '../../../../shared-ui/core/presentation.js';

// Mount official macOS Liquid Glass AppKit controls across both fixed
// toolbar chrome and in-page tabs, dropdowns, switches, and filter buttons
// (isolated from Classic). Track visible slots during scrolling.
const switches = {
  accountquota: 'quotaProbeEnabled',
  accountfingerprint: 'fingerprintProbeEnabled',
  accountprivate: 'allowPrivateNetwork',
  accountauto: 'scheduled',
  monitor: 'monitorEnabled',
  compare: 'modelCompare',
  login: 'startAtLogin',
  hidden: 'startHidden',
  tray: 'closeToTray',
  insecure: 'allowInsecureHubHttp'
};
const choices = {
  columns: 'fluent-radio-group[name="modelColumns"]',
  periods: '#periodTabs',
  activity: 'fluent-radio-group[name="activeDaysWindow"]',
  heatmap: 'fluent-radio-group[name="heatmapMetric"]',
  sync: 'fluent-radio-group[name="hubMode"]'
};
const popups = {
  accountprotocol: '[data-probe-field="protocol"]',
  accountmode: '[data-probe-field="mode"]',
  accountinterval: '[data-probe-field="intervalMinutes"]',
  accountzone: '[data-probe-field="timeZone"]',
  retention: '[name="monitorDays"]',
  probes: '[name="probeCount"]',
  baseline: '[name="referenceId"]',
  provider: '[data-limit-provider]',
  quotasource: '[data-limit-source]',
  usagesort: '[data-usage-list-sort]',
  modelsort: '[data-model-sort-select]',
  trenddevice: '[data-trends-device]',
  trendrange: '[data-trends-setting="trendsRange"]',
  trendmetric: '[data-trends-setting="trendsMetric"]',
  trendstack: '[data-trends-setting="trendsStack"]',
  language: '[name="language"]',
  theme: '[name="theme"]',
  currency: '[name="currency"]',
  surface: '[name="windowSurface"]',
  motion: '[name="reduceMotion"]',
  channel: '[name="updateChannel"]'
};
// The shared controller owns the active tab, filters and capability checks.
// Only the labels and the allowed selection identifiers go to AppKit.
const fingerprintGroups = {
  fingerprints: ['.fp-tabs', 'fpTab', 'aria-selected'],
  fpalerts: ['.fp-segmented', 'state', 'aria-pressed']
};
const navigationKeys = [
  'view', 'limitTab', 'usageTab', 'managementSection', 'managementTab', 'selectedModelId', 'selectedSessionId',
  'selectedDeviceId', 'selectedToolId', 'modelCompare', 'period', 'deviceFilter',
  'analysisClient', 'analysisModel', 'analysisProject', 'trendsRange', 'trendsMetric', 'trendsStack',
  'modelSort', 'sessionSort', 'projectSort', 'activeDaysWindow', 'heatmapMetric'
];
const slots = [
  'comparebar', 'usage', 'modelback', 'sessionback', 'device', 'calendar', 'filter', 'refresh', 'navigation',
  ...Object.keys(switches), ...Object.keys(choices), ...Object.keys(popups), ...Object.keys(fingerprintGroups)
];

export function installGlassToolbar(bridge, controlsAvailable, own, showFilter, controls, prefs, toggleSidebar) {
  const body = document.body;
  const content = document.getElementById('content');
  const periods = document.getElementById('periodTabs');
  const picker = document.getElementById('compactPeriod');
  const device = document.getElementById('deviceFilter');
  const calendar = document.getElementById('customRangeBtn');
  const refresh = document.getElementById('refreshBtn');
  const navigation = document.getElementById('menuToggle');
  const titleBar = document.querySelector('.topbar');
  const scope = document.querySelector('.scope-commandbar');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const reduceMotion = () => document.documentElement.dataset.motion === 'reduce' || motion.matches;
  const usageBar = () => content.querySelector('.usage-header-bar');
  const detailBack = () => content.querySelector('.usage-header-bar .model-detail-back');
  const backSlot = button => button.hasAttribute('data-close-model') ? 'modelback' : 'sessionback';
  function goBack(button) {
    dispatchAction('selectRecord', backSlot(button) === 'modelback' ? 'models' : 'sessions', '');
  }
  function backShortcut(event) {
    if (event.defaultPrevented || event.isComposing || !event.metaKey || event.altKey || event.shiftKey || event.ctrlKey
      || event.key !== '[' || !controlsAvailable()) return;
    const button = detailBack();
    if (!button || event.target.closest?.('input, textarea, [contenteditable], [role="dialog"]')
      || document.querySelector(':popover-open, .row-action-menu[open], #rangePopover:not(.hidden)')) return;
    event.preventDefault();
    if (!event.repeat) goBack(button);
  }
  function listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    own(() => target.removeEventListener(type, handler, options));
  }
  listen(window, 'keydown', backShortcut);
  const main = document.querySelector('.main');
  const toggle = slot => content.querySelector('fluent-switch[name="' + switches[slot] + '"]');
  const isDisabled = control => Boolean(control.disabled || control.hasAttribute?.('disabled'));
  const groupFor = slot => controls.overview?.active && (slot === 'heatmap' || slot === 'activity')
    ? null : document.querySelector(choices[slot]);
  const popup = slot => slot === 'device' ? device : content.querySelector('fluent-dropdown' + popups[slot]);
  const filterButton = () => content.querySelector('.usage-header-bar [data-analysis-toggle], .trends-toolbar [data-analysis-toggle]');
  let lastRequest = '{}';
  let revision = 0;
  let disposed = false;
  const rejected = new Set();
  let observedHeader;
  let observedTools;
  let observedList;
  let pendingFrame = 0;
  // Valid only between structural reports. It never owns a DOM or AppKit view.
  let scrollPlan;
  let lastScrollTop = main.scrollTop;
  // Track the latest dispatched value for async settings popups so rapid
  // back-and-forth clicks are never dropped against a lagging DOM `field.value`.
  const pendingPopupValues = new Map();
  const pendingPopupTimers = new Map();
  function clearPendingPopup(slot) {
    pendingPopupValues.delete(slot);
    const timer = pendingPopupTimers.get(slot);
    if (timer) {
      clearTimeout(timer);
      pendingPopupTimers.delete(slot);
    }
  }
  function rememberPendingPopup(slot, value) {
    clearPendingPopup(slot);
    pendingPopupValues.set(slot, value);
    pendingPopupTimers.set(slot, setTimeout(() => {
      clearPendingPopup(slot);
      // A failed save can leave the DOM unchanged. Reconcile the optimistic
      // AppKit selection even if no mutation or scroll follows the timeout.
      scheduleReport();
    }, 1800));
  }

  function deviceSlotVisible() {
    if (!device || !periods || periods.classList.contains('hidden')) return false;
    const field = device.closest('.device-filter');
    if (field?.classList.contains('hidden')) return false;
    if (scope?.hasAttribute('data-single-device')) return false;
    return true;
  }

  // AppKit can end tracking just before sending the chosen item. Keep
  // deferred stats out of that gap, including when another menu opens.
  let menuRelease;
  own(bridge.onDeviceMenuTracking(open => {
    const app = document.getElementById('app');
    cancelAnimationFrame(menuRelease);
    if (open) app.setAttribute('data-toolbar-menu-open', '');
    else menuRelease = requestAnimationFrame(() => {
      app.removeAttribute('data-toolbar-menu-open');
      document.dispatchEvent(new Event('toggle'));
    });
  }));

  // Settings can hide a section without removing its controls. Check the
  // same eligibility at measurement, asynchronous handoff and activation.
  function canMount(element) {
    // Closing the compact drawer restores focus to the trigger even for a
    // pointer click. Keep keyboard focus, but let AppKit reclaim that click.
    const focus = element === navigation ? ':focus-visible' : ':focus-within';
    return element && element.isConnected && !element.matches(focus)
      && !element.closest('[hidden], .hidden, [inert]:not([data-native-owner])');
  }

  own(bridge.onToolbarAction((slot, value) => {
    // The View menu also works when keyboard focus keeps the button in HTML.
    if (slot === 'sidebarCommand') {
      if (typeof value !== 'boolean' || navigation.getAttribute('aria-expanded') === String(value)
        || document.querySelector(':popover-open, .row-action-menu[open]')) return;
      if (main.closest('.mac-workspace')) return toggleSidebar();
      if (body.classList.contains('nav-open') || controlsAvailable({ reopeningDrawer: value })) {
        dispatchAction('toggleNavigation');
        if (main.inert) flushReport(false, { sync: true });
      }
      return;
    }
    if (!controlsAvailable() || !body.hasAttribute('data-native-glass-' + slot)) return;
    // A late AppKit action must not address a replacement page that happens
    // to use the same slot (for example, the Usage and Trends filters).
    if (!canMount(owners.get(slot))) return;
    if (slot !== 'filter') content.querySelector('#analysis-filter-panel:popover-open')?.hidePopover();
    if (slot === 'comparebar') {
      const bar = content.querySelector('.model-compare-bar');
      if (!bar) return;
      const chips = [...bar.querySelectorAll('[data-compare-model]')];
      // A scope change can replace the models before a native click arrives.
      if (!value || value.models?.length !== chips.length
        || chips.some((chip, i) => chip.dataset.compareModel !== value.models[i])) return;
      if (value.index === 0) dispatchAction('openComparison');
      else if (value.index === 1) dispatchAction('clearComparison');
      else if (chips[value.index - 2]) dispatchAction('toggleComparison', value.models[value.index - 2]);
    } else if (Object.hasOwn(switches, slot)) {
      const control = toggle(slot);
      if (!control || isDisabled(control) || typeof value !== 'boolean' || Boolean(control.checked) === value) return;
      if (slot === 'compare') dispatchAction('setCompareMode', value);
      else if (slot === 'monitor') dispatchAction('trace', 'enabled', value);
      else if (control.dataset?.probeField) dispatchAction('accountField', control.dataset.probeField, value);
      else dispatchAction('saveSetting', switches[slot], value);
    } else if (Object.hasOwn(choices, slot)) {
      if (slot === 'periods') {
        const model = controls.periods;
        if (!model?.items.some(item => item.value === value)) return;
        if (value === 'custom') dispatchAction('toggleRange');
        else if (model.selected !== value) dispatchAction('selectPeriod', value);
        return;
      }
      const group = groupFor(slot);
      const radio = group && [...group.querySelectorAll('fluent-radio')]
        .find(item => (item.value || item.getAttribute('value')) === value);
      if (!radio || radio.disabled || isDisabled(group)) return;
      if ((group.value || group.getAttribute('value')) !== value) {
        if (slot === 'columns') dispatchAction('setColumns', value);
        else if (slot === 'sync') dispatchAction('saveSetting', 'hubMode', value);
        else dispatchAction('setChoice', group.dataset.selection, value);
      }
    } else if (slot === 'modelback' || slot === 'sessionback') {
      const button = detailBack();
      if (button && button === owners.get(slot) && slot === backSlot(button)) goBack(button);
    } else if (slot === 'usage') {
      const tabs = usageBar()?.querySelectorAll('[data-usage-tab]') || [];
      if (Array.from(tabs).some(tab => tab.dataset.usageTab === value)) dispatchAction('selectUsageTab', value);
    } else if (Object.hasOwn(fingerprintGroups, slot)) {
      const [, key, selected] = fingerprintGroups[slot];
      const button = [...owners.get(slot).querySelectorAll('[data-fp-action]')]
        .find(item => item.dataset[key] === value);
      if (!button || isDisabled(button) || button.getAttribute(selected) === 'true') return;
      if (slot === 'fingerprints') dispatchAction('fingerprints', 'tab', { tab: value });
      else dispatchAction('fingerprints', 'set-alert-state', { state: value });
    } else if (slot === 'device' || Object.hasOwn(popups, slot)) {
      const field = popup(slot);
      if (!field || isDisabled(field) || field.closest('[hidden], .hidden, [inert]:not([data-native-owner])')) return;
      const effectiveCurrent = pendingPopupValues.has(slot) ? pendingPopupValues.get(slot) : field.value;
      if (effectiveCurrent === value || !field.enabledOptions.some(option => (option.value || option.getAttribute('value')) === value)) return;
      if (slot === 'device' || slot === 'trenddevice') dispatchAction('selectDevice', value);
      else if (slot === 'retention') dispatchAction('trace', 'days', value);
      else if (slot === 'probes' || slot === 'baseline') {
        field.value = value;
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
      else if (slot === 'provider') dispatchAction('selectProvider', value);
      else if (slot === 'quotasource') dispatchAction('selectQuotaSource', value);
      else if (slot === 'modelsort') dispatchAction('setSort', 'models', value);
      else if (slot === 'usagesort') dispatchAction('setSort', field.dataset.usageListSort, value);
      else if (field.dataset?.probeField) dispatchAction('accountField', field.dataset.probeField, value);
      else if (field.dataset.trendsSetting) dispatchAction('setTrend', field.dataset.trendsSetting, value);
      else {
        rememberPendingPopup(slot, value);
        dispatchAction('saveSetting', field.getAttribute('name'), value);
      }
    } else if (slot === 'calendar') {
      dispatchAction('toggleRange');
    } else if (slot === 'refresh') {
      if (refresh && !refresh.disabled) dispatchAction('refresh');
    } else if (slot === 'navigation') {
      if (main.closest('.mac-workspace')) return toggleSidebar({ fromNativeButton: true });
      dispatchAction('toggleNavigation');
      // The drawer can close before the next frame. Release the native
      // toolbar now so Escape can focus the renderer's menu button.
      if (main.inert) return flushReport(false, { sync: true });
    } else if (slot === 'filter') {
      if (!isDisabled(owners.get(slot))) void showFilter();
    }
    if (document.documentElement.dataset.surfaceTransition !== 'leaving') {
      scheduleReport();
    }
  }));

  // The slot owns only the inert attribute it set. Never release a modal
  // ancestor or transfer keyboard focus while a native request is pending.
  const owners = new Map();
  const paintedMenus = new Set();
  function releaseMenus() {
    for (const menu of paintedMenus) sizes.unobserve(menu);
    paintedMenus.clear();
  }
  function setOwner(slot, element) {
    const previous = owners.get(slot);
    if (previous === element) {
      // A breakpoint change can make the same trigger focusable temporarily.
      if (element && !element.inert) element.inert = true;
      return;
    }
    if (previous) {
      previous.removeAttribute('data-native-owner');
      previous.inert = false;
      owners.delete(slot);
    }
    if (!element || element.inert) return;
    element.setAttribute('data-native-owner', slot);
    element.inert = true;
    owners.set(slot, element);
  }

  function menuBounds() {
    // AppKit popovers and menus stack above the toolbar. For a renderer
    // fallback, retire only slots actually covered by its top-layer panel.
    // A closing popover leaves :popover-open before the display transition
    // removes its box. Keep controls below it until the last painted frame.
    const filterCover = '#analysis-filter-panel[popover]';
    const overlays = new Set(document.querySelectorAll(`fluent-listbox:popover-open, ${filterCover}, .row-action-menu[open] .row-action-popover`));
    // Closed menus lose :popover-open or [open] at the start of their
    // exit. Check only the previously visible menus, never every row.
    for (const menu of paintedMenus) {
      if (!overlays.has(menu) && menu.isConnected && menu.getAnimations().length) overlays.add(menu);
    }
    const covers = [];
    for (const menu of overlays) {
      const rect = menu.getBoundingClientRect();
      if (rect.width && rect.height) {
        covers.push(rect);
        if (!paintedMenus.has(menu)) {
          paintedMenus.add(menu);
          sizes.observe(menu, { box: 'border-box' });
        }
      } else overlays.delete(menu);
    }
    for (const menu of paintedMenus) {
      if (!overlays.has(menu)) {
        sizes.unobserve(menu);
        paintedMenus.delete(menu);
      }
    }
    return covers;
  }

  // Collect the control descriptions only on a full report. Keep candidates
  // outside the viewport too, so scrolling back across an edge remounts them.
  function collectControls() {
    const candidates = new Map();
    const bar = usageBar();
    const comparison = content.querySelector('.model-compare-bar');
    const interactive = !reduceMotion();

    function add(slot, element, details, reading = false) {
      if (!details.label || !canMount(element)) return;
      candidates.set(slot, { element, details, reading });
    }

    function addPopup(slot, field) {
      const options = [...field.querySelectorAll('fluent-option')];
      // Fluent propagates the field's disabled state to every option. Keep
      // the disabled native button, but leave individually disabled menu
      // items in the renderer whenever the list can be opened.
      const disabled = isDisabled(field);
      if (field.multiple || field.isCombobox || options.some(option => option.hidden || (!disabled && option.disabled))) return;
      const items = options.map(option => ({
        value: option.value || option.getAttribute('value') || '',
        title: option.textContent.trim()
      }));
      const selectedOption = options.find(option => option.selected || option.hasAttribute('selected'));
      const domSelected = field.value
        || selectedOption?.value
        || selectedOption?.getAttribute('value')
        || items[0]?.value
        || '';
      if (pendingPopupValues.has(slot) && domSelected === pendingPopupValues.get(slot)) {
        clearPendingPopup(slot);
      }
      const pending = pendingPopupValues.get(slot);
      const selected = pending && items.some(item => item.value === pending)
        ? pending
        : domSelected;
      if (!items.length || !selected) return;
      add(slot, field, {
        label: field.getAttribute('aria-label') || field.closest('label')?.querySelector('span')?.textContent.trim(),
        items,
        selected,
        disabled
      }, slot !== 'device');
    }

    if (navigation) {
      add('navigation', navigation, { label: navigation.getAttribute('aria-label'), interactive });
    }
    if (refresh && !refresh.classList.contains('hidden')) {
      add('refresh', refresh, {
        label: refresh.getAttribute('aria-label') || refresh.title || 'Refresh',
        disabled: Boolean(refresh.disabled),
        interactive
      });
    }

    if (!periods.classList.contains('hidden')) {
      if (deviceSlotVisible()) addPopup('device', device);
      if (!calendar.classList.contains('hidden')) {
        add('calendar', calendar, { label: calendar.getAttribute('aria-label'), interactive });
      }
    }

    for (const slot of Object.keys(popups)) {
      const field = popup(slot);
      if (field && canMount(field)) addPopup(slot, field);
    }

    for (const slot of Object.keys(switches)) {
      const control = toggle(slot);
      if (!control) continue;
      const label = document.getElementById(control.getAttribute('aria-labelledby'));
      const checked = typeof control.checked === 'boolean'
        ? control.checked
        : control.hasAttribute('checked');
      add(slot, control, {
        label: label?.textContent.trim() || control.getAttribute('aria-label'),
        checked,
        interactive,
        disabled: isDisabled(control)
      }, true);
    }

    if (canMount(comparison)) {
      const chips = [...comparison.querySelectorAll('[data-compare-model]')];
      add('comparebar', comparison, {
        label: comparison.querySelector('.model-compare-bar-items > span').textContent.trim(),
        models: chips.map(chip => chip.dataset.compareModel),
        remove: chips[0]?.title || '',
        clear: comparison.querySelector('[data-clear-compare]')?.textContent.trim() || '',
        start: comparison.querySelector('[data-open-compare-drawer]').textContent.trim(),
        interactive
      }, true);
    }

    if (controls.periods && (!periods.classList.contains('hidden') || picker?.clientWidth)) {
      add('periods', picker?.clientWidth ? picker : periods, { ...controls.periods, interactive });
    }
    for (const slot of Object.keys(choices)) {
      if (slot === 'periods') continue;
      const control = groupFor(slot);
      if (!control) continue;
      // A just-rendered Fluent group already has its value attribute before
      // the element upgrades. Don't drop the native tab during that interval.
      const items = [...control.querySelectorAll('fluent-radio')].map(item => ({
        value: item.value || item.getAttribute('value'),
        title: item.closest('label').textContent.trim()
      }));
      const selected = control.value || control.getAttribute('value');
      if (items.length && selected) {
        add(slot, control, {
          label: control.getAttribute('aria-label'), items, selected, interactive,
          disabled: isDisabled(control)
        }, true);
      }
    }

    const back = bar && detailBack();
    if (back) add(backSlot(back), back, { label: back.getAttribute('aria-label'), interactive });
    const group = bar?.querySelector('.page-tabs');
    if (group && group.querySelectorAll('[data-usage-tab]').length) {
      const tabs = [...group.querySelectorAll('[data-usage-tab]')];
      add('usage', group, {
        items: tabs.map(tab => ({ value: tab.dataset.usageTab, title: tab.textContent.trim() })),
        selected: tabs.find(tab => tab.classList.contains('active'))?.dataset.usageTab,
        label: group.getAttribute('aria-label'),
        interactive
      });
    }

    const fingerprints = content.querySelector('[data-model-fingerprints]');
    if (fingerprints) {
      for (const [slot, [selector, key, attribute]] of Object.entries(fingerprintGroups)) {
        const group = fingerprints.querySelector(selector);
        if (!group) continue;
        const buttons = [...group.querySelectorAll('[data-fp-action]')];
        const selected = buttons.find(button => button.getAttribute(attribute) === 'true');
        if (!selected || buttons.some(isDisabled) || buttons.some(item => item.offsetTop !== buttons[0].offsetTop)) continue;
        add(slot, group, {
          items: buttons.map(button => ({ value: button.dataset[key], title: button.textContent.trim() })),
          selected: selected.dataset[key],
          label: group.getAttribute('aria-label'), interactive
        }, true);
      }
    }
    const filter = filterButton();
    if (filter) {
      add('filter', filter, {
        label: filter.textContent.trim(), active: filter.hasAttribute('data-active'),
        disabled: isDisabled(filter), interactive
      }, !bar);
    }
    const hasReadingControls = [...candidates.values()].some(candidate => candidate.reading);
    return { candidates, bar, comparison, hasReadingControls, width: innerWidth, height: innerHeight };
  }

  // Full reports and position-only updates use the same clipping rules.
  // Read actual bounds rather than subtracting scrollTop: a sticky row or
  // comparison bar can stop moving while the rest of the page keeps going.
  function measureControls(plan, covers, visit) {
    const compact = !main.closest('.mac-workspace');
    const viewport = main.getBoundingClientRect();
    // The compact title stays above scrolling content. AppKit views
    // live outside Chromium's stacking order, so clip at its actual edge.
    const compactTitle = compact && titleBar;
    const clipTop = compactTitle ? compactTitle.getBoundingClientRect().bottom : viewport.top;
    const readingTop = Math.max(viewport.top, plan.bar?.getBoundingClientRect().bottom ?? viewport.top);
    const floatingBar = plan.comparison?.getBoundingClientRect();
    for (const [slot, { element, details, reading }] of plan.candidates) {
      const rect = element === plan.comparison ? floatingBar : element.getBoundingClientRect();
      const { x, y, width, height } = rect;
      if (height <= 0 || height > (slot === 'comparebar' ? 64 : 46) || width <= 0) continue;
      const top = slot === 'navigation' || slot === 'refresh' ? viewport.top : clipTop;
      if ((compact || reading) && (y < Math.max(0, top, reading ? readingTop : 0)
        || y + height > Math.min(viewport.bottom, innerHeight)
        || x < viewport.left || x + width > viewport.right)) continue;
      const overlaps = r => r.left < x + width && r.right > x && r.top < y + height && r.bottom > y;
      if (covers.some(overlaps) || (floatingBar && slot !== 'comparebar' && overlaps(floatingBar))) continue;
      // AppKit fits its own segment labels and can fall back to a menu.
      if (!Array.isArray(details.items) && !element.matches('fluent-dropdown')
        && element.scrollWidth > element.clientWidth + 1) continue;
      visit(slot, element, { x, y, width, height }, details);
    }
  }

  function layouts(elements) {
    const next = {};
    if (body.dataset.windowSurface !== 'liquid-glass' || !controlsAvailable()) {
      releaseMenus();
      return next;
    }
    const covers = menuBounds();
    const plan = collectControls();
    const sent = {};
    measureControls(plan, covers, (slot, element, rect, details) => {
      elements.set(slot, element);
      sent[slot] = rect;
      next[slot] = { ...rect, ...details };
    });
    if (!covers.length && typeof bridge.moveGlassToolbar === 'function') {
      scrollPlan = { ...plan, sent, busy: false, dirty: false };
    }
    return next;
  }

  // Never queue an animation's worth of positions. A structural report
  // supersedes this plan; its late reply must not reclaim new controls.
  function followScroll() {
    const plan = scrollPlan;
    if (!plan || inFlight || body.dataset.windowSurface !== 'liquid-glass'
      || plan.width !== innerWidth || plan.height !== innerHeight
      || !controlsAvailable() || rejected.size || paintedMenus.size) return false;
    for (const { element } of plan.candidates.values()) {
      if (!canMount(element)) return false;
    }
    const positions = {};
    let visible = 0;
    let changed = false;
    let invalid = false;
    measureControls(plan, [], (slot, element, rect) => {
      visible++;
      const last = plan.sent[slot];
      if (!last || owners.get(slot) !== element || last.width !== rect.width || last.height !== rect.height) {
        invalid = true;
      } else if (last.x !== rect.x || last.y !== rect.y) {
        positions[slot] = rect;
        changed = true;
      }
    });
    if (invalid || visible !== owners.size) return false;
    if (plan.busy) {
      plan.dirty = changed;
      return true;
    }
    if (!changed) return true;
    // A later full layout may be identical to the pre-scroll one.
    lastRequest = null;
    plan.busy = true;
    plan.dirty = false;
    Object.assign(plan.sent, positions);
    bridge.moveGlassToolbar(positions).catch(() => false).then(ok => {
      if (disposed || plan !== scrollPlan) return;
      plan.busy = false;
      if (ok !== true) return commitBeforePaint();
      if (plan.dirty && !pendingFrame) {
        plan.dirty = false;
        if (!followScroll()) return commitBeforePaint();
      }
    });
    return true;
  }

  // A quiet render can replace the nodes while AppKit is attaching an
  // identical layout. Apply the reply to the latest measured controls.
  let measured;
  let inFlight;
  let positionChanged = false;
  function sameControls(elements, next) {
    if (!inFlight || inFlight.width !== innerWidth || inFlight.height !== innerHeight
      || elements.size !== measured.size) return false;
    for (const [slot, node] of elements) {
      if (measured.get(slot) !== node) return false;
      const previous = inFlight.layout[slot];
      const current = next[slot];
      if (JSON.stringify({ ...previous, x: current.x, y: current.y }) !== JSON.stringify(current)) return false;
    }
    return true;
  }

  function applyAttached(attached, next) {
    inFlight = null;
    rejected.clear();
    body.removeAttribute('data-mac-pending-controls');
    for (const slot of slots) {
      const isAttached = Boolean(measured.get(slot)?.isConnected && attached?.includes(slot));
      setOwner(slot, isAttached ? measured.get(slot) : null);
      if (next[slot] && !isAttached) rejected.add(slot);
      body.toggleAttribute('data-native-glass-' + slot, isAttached);
    }
  }

  const overviewAvailable = () => controlsAvailable() && !menuBounds().length;

  const syncWorkspace = installWorkspaceControls(bridge, overviewAvailable, own);

  function flushReport(force = false, { sync = false } = {}) {
    scrollPlan = null;
    controls.overview?.sync(overviewAvailable, reduceMotion());
    syncWorkspace?.();
    if (pendingFrame) {
      cancelAnimationFrame(pendingFrame);
      pendingFrame = 0;
    }
    // Never re-attach native controls over the retiring window's transition curtain;
    // release DOM slot hiding so pixel-aligned fallbacks fade out cleanly with `.app`.
    if (document.documentElement.dataset.surfaceTransition === 'leaving') {
      revision++;
      inFlight = null;
      body.removeAttribute('data-mac-pending-controls');
      lastRequest = '';
      for (const slot of slots) {
        setOwner(slot, null);
        body.removeAttribute('data-native-glass-' + slot);
      }
      return Promise.resolve();
    }
    const header = usageBar();
    if (header !== observedHeader) {
      if (observedHeader) sizes.unobserve(observedHeader);
      if (header) sizes.observe(header);
      observedHeader = header;
    }
    const list = content.querySelector('.overview-health, .tools-layout > .tool-picker, .devices-layout > .panel:first-child');
    if (list !== observedList) {
      if (observedList) {
        sizes.unobserve(observedList);
        observedList.removeAttribute('data-mac-pin-list');
      }
      if (list) sizes.observe(list, { box: 'border-box' });
      observedList = list;
    }
    if (list) {
      list.toggleAttribute('data-mac-pin-list', list.offsetHeight + (header?.offsetHeight || 0) + 24 <= main.clientHeight);
    }
    const trends = !header ? content.querySelector('.trends-toolbar') : null;
    const tools = trends || content.querySelector(header
      ? '.model-toolbar, .view-toolbar:has([data-usage-list-sort])'
      : '.view-toolbar:has([data-limit-provider])');
    if (tools !== observedTools) {
      if (observedTools) sizes.unobserve(observedTools);
      if (tools) sizes.observe(tools);
      observedTools = tools;
    }
    // Account for wrapping, localization and zoom when keeping keyboard
    // focus clear of the pinned search row. These do not change on scroll.
    const pinned = tools && getComputedStyle(tools).position === 'sticky';
    body.toggleAttribute('data-mac-pinned-trends', Boolean(pinned && trends));
    if (tools || header) {
      const tabsHeight = (header?.offsetHeight || 0) + 'px';
      const toolsHeight = pinned ? tools.offsetHeight + 'px' : '0px';
      if (main.style.getPropertyValue('--mac-tabs-height') !== tabsHeight) main.style.setProperty('--mac-tabs-height', tabsHeight);
      if (main.style.getPropertyValue('--mac-tools-height') !== toolsHeight) main.style.setProperty('--mac-tools-height', toolsHeight);
    } else if (main.style.getPropertyValue('--mac-tools-height')) {
      main.style.removeProperty('--mac-tabs-height');
      main.style.removeProperty('--mac-tools-height');
    }
    const elements = new Map();
    const next = layouts(elements);
    const key = JSON.stringify([innerWidth, innerHeight, next]);
    // If AppKit falls behind, keep just the latest scroll position. A
    // clipped slot, replacement page or changed value always goes through
    // immediately, even while earlier positions await their replies.
    positionChanged = !sync && force !== true && key !== lastRequest && sameControls(elements, next);
    if (positionChanged) return Promise.resolve();
    measured = elements;
    if (force !== true && key === lastRequest && !(sync && inFlight)) {
      for (const slot of [...owners.keys()]) setOwner(slot, elements.get(slot));
      return Promise.resolve();
    }
    lastRequest = key;
    const request = ++revision;
    // User-initiated view, tab and settings-section switches align AppKit
    // before Chromium commits the current frame so retiring and incoming
    // Liquid Glass controls swap on the same vsync without a 1-frame hitch.
    if (sync === true && typeof bridge.setGlassToolbarSync === 'function') {
      let attached;
      try {
        attached = bridge.setGlassToolbarSync(next) || [];
      } catch (_) {
        if (request === revision) lastRequest = '';
        attached = [];
      }
      if (!disposed && request === revision) applyAttached(attached, next);
      return Promise.resolve();
    }
    inFlight = { layout: next, width: innerWidth, height: innerHeight };
    // Usage recreates its DOM tabs on each selection but keeps the same
    // AppKit segment group. Route the next click immediately to the live
    // tabs. Never transfer a page-specific action like the filter this way.
    if (next.usage && owners.has('usage')) setOwner('usage', elements.get('usage'));
    // Suppress the first fallback paint only while an eligible native view
    // is being mounted. A clipped slot or a failed request stays usable.
    const pending = slots.filter(slot => next[slot]
      && !rejected.has(slot) && !body.hasAttribute('data-native-glass-' + slot));
    if (pending.length) body.setAttribute('data-mac-pending-controls', pending.join(' '));
    else body.removeAttribute('data-mac-pending-controls');
    for (const slot of slots) {
      if (!next[slot]) {
        rejected.delete(slot);
        setOwner(slot, null);
        body.removeAttribute('data-native-glass-' + slot);
      }
    }
    // Transfer visibility and keyboard ownership together, after AppKit has
    // acknowledged the entire batch. An older response cannot claim a new slot.
    return bridge.setGlassToolbar(next).catch(() => {
      if (request === revision) lastRequest = '';
      return [];
    }).then(attached => {
      if (disposed || request !== revision) return;
      inFlight = null;
      // A modal, section change or Tab press may precede the next frame.
      // An empty acknowledgement still needs to release the old owners.
      if (measured.size && (!controlsAvailable()
        || [...measured.values()].some(element => !canMount(element)))) {
        lastRequest = null;
        return commitBeforePaint();
      }
      applyAttached(attached, next);
      if (positionChanged) return commitBeforePaint();
    });
  }

  // Coalesce DOM mutations and resize notifications into one animation frame
  // so AppKit views never chase mid-hydration layouts across multiple IPC turns.
  function scheduleReport(force = false) {
    if (disposed) return Promise.resolve();
    if (force === true) {
      return flushReport(true);
    }
    scrollPlan = null;
    return scheduleFrame();
  }

  scheduleReport.needsRetry = () => rejected.size > 0;

  function scheduleFrame() {
    if (!pendingFrame) {
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = 0;
        if (!disposed && !followScroll()) flushReport(false);
      });
    }
    return Promise.resolve();
  }

  function hasStructuralSlotChange() {
    for (const [slot, owner] of owners) {
      if (!owner.isConnected || owner.closest('[hidden], .hidden')) return true;
      if (slot === 'device' && !deviceSlotVisible()) return true;
    }
    const hasNewCandidate = (slot, el) => Boolean(el && !owners.has(slot) && !el.closest('[hidden], .hidden'));
    for (const slot of Object.keys(popups)) {
      if (hasNewCandidate(slot, popup(slot))) return true;
    }
    for (const slot of Object.keys(switches)) {
      if (hasNewCandidate(slot, toggle(slot))) return true;
    }
    for (const slot of Object.keys(choices)) {
      if (slot === 'periods') continue;
      if (hasNewCandidate(slot, groupFor(slot))) return true;
    }
    const back = detailBack();
    if (back && hasNewCandidate(backSlot(back), back)) return true;
    if (hasNewCandidate('usage', usageBar()?.querySelector('.page-tabs'))) return true;
    for (const [slot, [selector]] of Object.entries(fingerprintGroups)) {
      if (hasNewCandidate(slot, content.querySelector(selector))) return true;
    }
    if (hasNewCandidate('filter', filterButton())) return true;
    if (hasNewCandidate('comparebar', content.querySelector('.model-compare-bar'))) return true;
    return false;
  }

  scheduleReport.syncImmediate = ({ quiet = false, contentChanged = true } = {}) => {
    if (disposed) return;
    controls.overview?.invalidate();
    if (controls.overview?.active && quiet) controls.overview.sync(overviewAvailable, reduceMotion());
    if (quiet && contentChanged) syncWorkspace?.();
    if (quiet && (!contentChanged || !hasStructuralSlotChange())) return;
    void flushReport(false, { sync: true });
  };

  // The AppKit views and the document have different compositors. Commit
  // user navigation once the shared render has restored scroll and focus,
  // before a synchronous settings write can occupy the main thread.
  let commit;
  function commitBeforePaint() {
    if (!commit) {
      commit = Promise.resolve().then(() => {
        commit = null;
        if (disposed) return;
        flushReport(false);
      });
    }
    return commit;
  }
  listen(content, 'workspace-rendered', ({ detail }) => {
    if (!detail.quiet && !bridge.setGlassToolbarSync) commitBeforePaint();
  });
  listen(content, 'settings-section-change', () => {
    if (!bridge.setGlassToolbarSync) commitBeforePaint();
  });

  // A tab click saves the cleared detail and the new route separately.
  // Scope and sort changes can also replace the controls in a single turn.
  // Merge only same-turn navigation patches. Keep the original persistence
  // promise and error handling, even if native layout fails.
  if (prefs) {
    const originalSave = prefs.save;
    const save = originalSave.bind(prefs);
    let batch;
    const saveNavigation = (patch = {}) => {
      if (!batch && !navigationKeys.some(key => Object.hasOwn(patch, key))) return save(patch);
      if (!batch) {
        const changes = {};
        const persist = () => {
          batch = null;
          return save(changes);
        };
        batch = { changes, result: commitBeforePaint().then(persist, persist) };
      }
      Object.assign(batch.changes, patch);
      return batch.result;
    };
    prefs.save = saveNavigation;
    own(() => {
      if (prefs.save === saveNavigation) prefs.save = originalSave;
    });
  }

  // Top-layer menus can resize without resizing the workspace. Recheck
  // covered native slots before paint, keeping ordinary resizes batched.
  const sizes = new ResizeObserver(entries => {
    if (paintedMenus.size && entries.some(entry => paintedMenus.has(entry.target))) commitBeforePaint();
    else scheduleReport();
  });
  for (const node of [periods, picker, device, calendar, refresh, navigation, scope, document.querySelector('.mac-toolbar'), titleBar].filter(Boolean)) {
    sizes.observe(node);
  }
  // Fluent switches reflect a programmatic disabled change through tabindex.
  // Ignore roving tab stops elsewhere to avoid a layout read on every arrow key.
  const observer = new MutationObserver(records => {
    if (records.some(record => record.attributeName !== 'tabindex' || record.target.localName === 'fluent-switch')) {
      scheduleReport();
    }
  });
  observer.observe(periods, { attributes: true, attributeFilter: ['value', 'class'], childList: true });
  observer.observe(device, { childList: true, subtree: true, attributes: true, attributeFilter: ['title', 'selected', 'value', 'disabled'] });
  if (refresh) observer.observe(refresh, { attributes: true, attributeFilter: ['disabled', 'aria-label', 'title', 'class'] });
  if (calendar) observer.observe(calendar, { attributes: true, attributeFilter: ['class', 'aria-label'] });
  if (scope) observer.observe(scope, { attributes: true, attributeFilter: ['data-single-device', 'class'] });
  sizes.observe(content);
  observer.observe(content, {
    childList: true,
    subtree: true,
    attributes: true,
    // Opening a row menu changes coverage before its toggle event fires.
    attributeFilter: ['hidden', 'open', 'checked', 'disabled', 'tabindex', 'selected', 'value', 'data-active']
  });
  listen(content, 'change', () => scheduleReport());
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion', 'data-theme'] });
  if (controls.overview) {
    // A new AppKit palette or a contrast change need not replace any content.
    observer.observe(body, { attributes: true, attributeFilter: ['style'] });
    // Shared text prompts mount directly on the body, outside #content.
    // Suspend the reader before the dialog paints and resume on dismissal.
    const prompts = new MutationObserver(records => {
      if (records.some(record => [...record.addedNodes, ...record.removedNodes]
        .some(node => node.matches?.('.inline-prompt-backdrop')))) commitBeforePaint();
    });
    prompts.observe(body, { childList: true });
    own(() => prompts.disconnect());
    listen(matchMedia('(prefers-contrast: more), (forced-colors: active)'), 'change', () => scheduleReport());
  }
  const liveLabel = document.getElementById('liveLabel');
  if (liveLabel && controls.overview) {
    // Stream changes can arrive independently of a report render.
    const live = new MutationObserver(() => {
      if (content.querySelector('.overview-workspace')) {
        controls.overview.invalidate();
        scheduleReport();
      }
    });
    live.observe(liveLabel, { childList: true, characterData: true, subtree: true });
    own(() => live.disconnect());
  }
  function onScroll() {
    const top = main.scrollTop;
    // Retina and zoomed pages can cross the clipping edge in half a point.
    if (disposed || top === lastScrollTop) return;
    lastScrollTop = top;
    // The pinned filter row stays put. A compact window can still have a
    // separate scrolling scope row above it.
    if (body.hasAttribute('data-mac-pinned-trends') && observedTools?.isConnected
      && (main.closest('.mac-workspace') || periods.classList.contains('hidden'))) return;
    if (main.closest('.mac-workspace')) {
      const hasReadingControls = scrollPlan ? scrollPlan.hasReadingControls
        : content.querySelector('fluent-switch, fluent-radio-group, fluent-dropdown, .trends-toolbar [data-analysis-toggle], .model-compare-bar');
      if (!hasReadingControls) return;
    }
    scheduleFrame();
  }
  listen(main, 'scroll', onScroll, { passive: true });
  function prepareOverlay(event) {
    if (event.defaultPrevented || event.newState !== 'open'
      || !event.target.matches('fluent-listbox, #analysis-filter-panel')) return;
    // The popover is placed in a microtask. A toggle notification alone
    // can arrive after the first painted frame.
    queueMicrotask(() => {
      if (!disposed && event.target.matches(':popover-open')) commitBeforePaint();
    });
  }
  function finishOverlay(event) {
    if (event.propertyName === 'display' && event.target.matches('#analysis-filter-panel, #rangePopover, #navScrim, .drawer, .auth-gate, fluent-listbox')
      || event.propertyName === 'content-visibility' && event.target.matches('.row-action-menu')) {
      scheduleReport();
    }
  }
  listen(document, 'beforetoggle', prepareOverlay, true);
  listen(document, 'transitionend', finishOverlay, true);
  listen(document, 'transitioncancel', finishOverlay, true);
  for (const type of ['focusin', 'focusout']) {
    listen(document, type, event => {
      if (event.target === navigation || event.target.closest?.('.model-detail-back')
        || event.target.closest?.('.model-compare-bar, [data-analysis-toggle], fluent-switch, fluent-radio-group, fluent-dropdown, .page-tabs, #customRangeBtn, #refreshBtn')) {
        if (type === 'focusin' && inFlight) commitBeforePaint();
        else scheduleReport();
      }
    });
  }
  listen(window, 'resize', () => scheduleReport());
  listen(document, 'toggle', () => scheduleReport(), true);
  listen(motion, 'change', () => scheduleReport());
  own(() => {
    disposed = true;
    scrollPlan = null;
    paintedMenus.clear();
    for (const slot of [...pendingPopupTimers.keys()]) clearPendingPopup(slot);
    for (const slot of [...owners.keys()]) setOwner(slot, null);
    cancelAnimationFrame(pendingFrame);
    cancelAnimationFrame(menuRelease);
    sizes.disconnect();
    observer.disconnect();
  });
  return scheduleReport;
}
