import { dispatchAction } from '../../../../shared-ui/core/presentation.js';

// Fixed controls stay mounted. Temporarily detach scrolling controls until
// their slots are stationary and fully inside the reading viewport.
const switches = {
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
  provider: '[data-limit-provider]',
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
const slots = [
  'comparebar', 'usage', 'device', 'calendar', 'filter', 'refresh',
  ...Object.keys(switches), ...Object.keys(choices), ...Object.keys(popups)
];

export function installGlassToolbar(bridge, controlsAvailable, own, showFilter, controls) {
  const body = document.body;
  const content = document.getElementById('content');
  const periods = document.getElementById('periodTabs');
  const device = document.getElementById('deviceFilter');
  const calendar = document.getElementById('customRangeBtn');
  const refresh = document.getElementById('refreshBtn');
  const scope = document.querySelector('.scope-commandbar');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const usageBar = () => content.querySelector('.usage-header-bar');
  const main = document.querySelector('.main');
  const toggle = slot => content.querySelector('fluent-switch[name="' + switches[slot] + '"]');
  const groupFor = slot => document.querySelector(choices[slot]);
  const popup = slot => slot === 'device' ? device : content.querySelector('fluent-dropdown' + popups[slot]);
  const filterButton = () => content.querySelector('.usage-header-bar [data-analysis-toggle], .trends-toolbar [data-analysis-toggle]');
  let lastRequest = '{}';
  let revision = 0;
  let disposed = false;
  let observedHeader;
  let pendingFrame = 0;
  let lastScrollTop = main.scrollTop;
  let scrolling = false;
  let scrollIdleTimer = 0;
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
    pendingPopupTimers.set(slot, setTimeout(() => clearPendingPopup(slot), 1800));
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

  own(bridge.onToolbarAction((slot, value) => {
    if (!controlsAvailable() || !body.hasAttribute('data-native-glass-' + slot)) return;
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
      if (!control || control.disabled || typeof value !== 'boolean' || Boolean(control.checked) === value) return;
      if (slot === 'compare') dispatchAction('setCompareMode', value);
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
      if (!radio || radio.disabled || group.disabled) return;
      if ((group.value || group.getAttribute('value')) !== value) {
        if (slot === 'columns') dispatchAction('setColumns', value);
        else if (slot === 'sync') dispatchAction('saveSetting', 'hubMode', value);
        else dispatchAction('setChoice', group.dataset.selection, value);
      }
    } else if (slot === 'usage') {
      const tabs = usageBar()?.querySelectorAll('[data-usage-tab]') || [];
      if (Array.from(tabs).some(tab => tab.dataset.usageTab === value)) dispatchAction('selectUsageTab', value);
    } else if (slot === 'device' || Object.hasOwn(popups, slot)) {
      const field = popup(slot);
      if (!field || field.disabled || field.closest('[hidden], .hidden, [inert]:not([data-native-owner])')) return;
      const effectiveCurrent = pendingPopupValues.has(slot) ? pendingPopupValues.get(slot) : field.value;
      if (effectiveCurrent === value || !field.enabledOptions.some(option => (option.value || option.getAttribute('value')) === value)) return;
      if (slot === 'device' || slot === 'trenddevice') dispatchAction('selectDevice', value);
      else if (slot === 'provider') dispatchAction('selectProvider', value);
      else if (slot === 'modelsort') dispatchAction('setSort', 'models', value);
      else if (slot === 'usagesort') dispatchAction('setSort', field.dataset.usageListSort, value);
      else if (field.dataset.trendsSetting) dispatchAction('setTrend', field.dataset.trendsSetting, value);
      else {
        rememberPendingPopup(slot, value);
        dispatchAction('saveSetting', field.getAttribute('name'), value);
      }
    } else if (slot === 'calendar') {
      dispatchAction('toggleRange');
    } else if (slot === 'refresh') {
      if (refresh && !refresh.disabled) dispatchAction('refresh');
    } else if (slot === 'filter') {
      void showFilter();
    }
    if (document.documentElement.dataset.surfaceTransition !== 'leaving') {
      scheduleReport();
    }
  }));

  // The slot owns only the inert attribute it set. Never release a modal
  // ancestor or transfer keyboard focus while a native request is pending.
  const owners = new Map();
  function setOwner(slot, element) {
    const previous = owners.get(slot);
    if (previous === element) return;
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

  function layouts(elements) {
    const next = {};
    if (body.dataset.windowSurface !== 'liquid-glass' || !controlsAvailable()) return next;
    const compact = !main.closest('.mac-workspace');
    if (scrolling) next.scrolling = true;
    const viewport = main.getBoundingClientRect();
    // AppKit popovers and menus stack above the toolbar. For a renderer
    // fallback, retire only slots actually covered by its top-layer panel.
    const covers = [...document.querySelectorAll('fluent-listbox:popover-open, #analysis-filter-panel:popover-open, .row-action-menu[open] .row-action-popover')]
      .map(node => node.getBoundingClientRect());
    const preference = document.documentElement.dataset.motion;
    const interactive = preference !== 'reduce' && !motion.matches;

    function add(slot, element, details) {
      if (!element || !details.label || element.matches(':focus-within') || element.closest('[inert]:not([data-native-owner])')) return;
      const { x, y, width, height } = element.getBoundingClientRect();
      // In compact windows the entire toolbar scrolls, and a wide,
      // horizontally scrollable group must stay in the renderer.
      if (compact && (scrolling || y < Math.max(0, viewport.top) || y + height > Math.min(viewport.bottom, innerHeight)
        || x < viewport.left || x + width > viewport.right || element.closest('[inert]:not([data-native-owner])'))) return;
      if (covers.some(r => r.left < x + width && r.right > x && r.top < y + height && r.bottom > y)) return;
      if (height > 0 && height <= (slot === 'comparebar' ? 64 : 46) && width > 0 && element.scrollWidth <= element.clientWidth + 1) {
        elements.set(slot, element);
        next[slot] = { x, y, width, height, ...details };
      }
    }

    function addPopup(slot, field) {
      const options = [...field.querySelectorAll('fluent-option')];
      // Preserve disabled items, complex lists and custom inputs in the
      // existing menu path rather than presenting an incomplete menu.
      if (field.multiple || field.isCombobox || options.some(option => option.hidden || option.disabled)) return;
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
        selected
      });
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

    // Never float a scrolling control over the fixed header, a clipped
    // settings section, or while .main is actively scrolling.
    const bar = usageBar();
    const readingTop = Math.max(viewport.top, bar?.getBoundingClientRect().bottom ?? viewport.top);
    function visible(control, includeDisabled = false) {
      if (scrolling) return false;
      if (!control || (!includeDisabled && control.disabled) || control.closest('[inert]:not([data-native-owner]), [hidden], .hidden')
        || control.matches(':focus-within')) return false;
      const bounds = control.getBoundingClientRect();
      return bounds.height > 0 && bounds.top >= readingTop && bounds.bottom <= Math.min(innerHeight, viewport.bottom)
        && bounds.left >= viewport.left && bounds.right <= viewport.right;
    }

    for (const slot of Object.keys(popups)) {
      const field = popup(slot);
      if (visible(field)) addPopup(slot, field);
    }

    for (const slot of Object.keys(switches)) {
      const control = toggle(slot);
      if (!visible(control, slot === 'compare')) continue;
      const label = document.getElementById(control.getAttribute('aria-labelledby'));
      const checked = typeof control.checked === 'boolean'
        ? control.checked
        : control.hasAttribute('checked');
      add(slot, control, {
        label: label?.textContent.trim(),
        checked,
        interactive,
        ...(slot === 'compare' ? { disabled: Boolean(control.disabled) } : {})
      });
    }

    const comparison = content.querySelector('.model-compare-bar');
    if (!compact && visible(comparison)) {
      const chips = [...comparison.querySelectorAll('[data-compare-model]')];
      add('comparebar', comparison, {
        label: comparison.querySelector('.model-compare-bar-items > span').textContent.trim(),
        models: chips.map(chip => chip.dataset.compareModel),
        remove: chips[0]?.title || '',
        clear: comparison.querySelector('[data-clear-compare]')?.textContent.trim() || '',
        start: comparison.querySelector('[data-open-compare-drawer]').textContent.trim(),
        interactive
      });
    }

    if (controls.periods && !periods.classList.contains('hidden')) {
      add('periods', periods, { ...controls.periods, interactive });
    }
    for (const slot of Object.keys(choices)) {
      if (slot === 'periods') continue;
      const control = groupFor(slot);
      if (!visible(control)) continue;
      // A just-rendered Fluent group already has its value attribute before
      // the element upgrades. Don't drop the native tab during that interval.
      const items = [...control.querySelectorAll('fluent-radio')].map(item => ({
        value: item.value || item.getAttribute('value'),
        title: item.closest('label').textContent.trim()
      }));
      const selected = control.value || control.getAttribute('value');
      if (items.length && selected) {
        add(slot, control, { label: control.getAttribute('aria-label'), items, selected, interactive });
      }
    }

    const group = bar?.querySelector('.page-tabs');
    if (group) {
      const tabs = [...group.querySelectorAll('[data-usage-tab]')];
      add('usage', group, {
        items: tabs.map(tab => ({ value: tab.dataset.usageTab, title: tab.textContent.trim() })),
        selected: tabs.find(tab => tab.classList.contains('active'))?.dataset.usageTab,
        label: group.getAttribute('aria-label'),
        interactive
      });
    }

    const filter = filterButton();
    if (filter && (bar || visible(filter))) {
      add('filter', filter, { label: filter.textContent.trim(), active: filter.hasAttribute('data-active'), interactive });
    }
    return next;
  }

  // A quiet render can replace the nodes while AppKit is attaching an
  // identical layout. Apply the reply to the latest measured controls.
  let measured;
  function applyAttached(attached) {
    for (const slot of slots) {
      const isAttached = Boolean(measured.get(slot)?.isConnected && attached?.includes(slot));
      setOwner(slot, isAttached ? measured.get(slot) : null);
      body.toggleAttribute('data-native-glass-' + slot, isAttached);
    }
  }

  function flushReport(force = false, { sync = false } = {}) {
    if (pendingFrame) {
      cancelAnimationFrame(pendingFrame);
      pendingFrame = 0;
    }
    // Never re-attach native controls over the retiring window's transition curtain;
    // release DOM slot hiding so pixel-aligned fallbacks fade out cleanly with `.app`.
    if (document.documentElement.dataset.surfaceTransition === 'leaving') {
      revision++;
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
    const elements = new Map();
    const next = layouts(elements);
    measured = elements;
    const key = JSON.stringify([innerWidth, innerHeight, next]);
    if (force !== true && key === lastRequest) {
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
      if (!disposed && request === revision) applyAttached(attached);
      return Promise.resolve();
    }
    // Transfer visibility and keyboard ownership together, after AppKit has
    // acknowledged the entire batch. An older response cannot claim a new slot.
    return bridge.setGlassToolbar(next).catch(() => {
      if (request === revision) lastRequest = '';
      return [];
    }).then(attached => {
      if (disposed || request !== revision) return;
      applyAttached(attached);
    });
  }

  // Coalesce DOM mutations and resize notifications into one animation frame
  // so AppKit views never chase mid-hydration layouts across multiple IPC turns.
  function scheduleReport(force = false) {
    if (disposed) return Promise.resolve();
    if (force === true) {
      if (pendingFrame) cancelAnimationFrame(pendingFrame);
      return flushReport(true);
    }
    if (!pendingFrame) {
      pendingFrame = requestAnimationFrame(() => flushReport(false));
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
    if (hasNewCandidate('usage', usageBar()?.querySelector('.page-tabs'))) return true;
    if (hasNewCandidate('filter', filterButton())) return true;
    if (hasNewCandidate('comparebar', content.querySelector('.model-compare-bar'))) return true;
    return false;
  }

  scheduleReport.syncImmediate = ({ quiet = false, contentChanged = true } = {}) => {
    if (disposed || scrolling) return;
    if (quiet && (!contentChanged || !hasStructuralSlotChange())) return;
    void flushReport(false, { sync: true });
  };

  const sizes = new ResizeObserver(() => scheduleReport());
  for (const node of [periods, device, calendar, refresh, scope, document.querySelector('.mac-toolbar'), document.querySelector('.topbar')].filter(Boolean)) {
    sizes.observe(node);
  }
  const observer = new MutationObserver(() => scheduleReport());
  observer.observe(periods, { attributes: true, attributeFilter: ['value', 'class'], childList: true });
  observer.observe(device, { childList: true, subtree: true, attributes: true, attributeFilter: ['title', 'selected', 'value'] });
  if (refresh) observer.observe(refresh, { attributes: true, attributeFilter: ['disabled', 'aria-label', 'title', 'class'] });
  if (calendar) observer.observe(calendar, { attributes: true, attributeFilter: ['class', 'aria-label'] });
  if (scope) observer.observe(scope, { attributes: true, attributeFilter: ['data-single-device', 'class'] });
  sizes.observe(content);
  observer.observe(content, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden', 'checked', 'disabled', 'selected', 'value', 'data-active']
  });
  content.addEventListener('change', () => scheduleReport());
  observer.observe(body, { attributes: true, attributeFilter: ['data-native-glass-sidebar'] });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  main.addEventListener('scroll', () => {
    if (Math.abs(main.scrollTop - lastScrollTop) < 1 && !scrolling) return;
    lastScrollTop = main.scrollTop;
    const hasScrollingControls = !main.closest('.mac-workspace')
      || Boolean(content.querySelector('fluent-switch, fluent-radio-group, fluent-dropdown, .trends-toolbar [data-analysis-toggle], .model-compare-bar'));
    if (!hasScrollingControls) return;
    if (!scrolling) {
      scrolling = true;
      scheduleReport();
    }
    clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(() => {
      scrolling = false;
      scheduleReport();
    }, 120);
  }, { passive: true });
  main.addEventListener('scrollend', () => {
    clearTimeout(scrollIdleTimer);
    if (scrolling) {
      scrolling = false;
      scheduleReport();
    }
  }, { passive: true });
  for (const type of ['focusin', 'focusout']) {
    document.addEventListener(type, event => {
      if (event.target.closest?.('.model-compare-bar, [data-analysis-toggle], fluent-switch, fluent-radio-group, fluent-dropdown, .page-tabs, #customRangeBtn, #refreshBtn')) {
        scheduleReport();
      }
    });
  }
  window.addEventListener('resize', () => scheduleReport());
  document.addEventListener('toggle', () => scheduleReport(), true);
  motion.addEventListener('change', () => scheduleReport());
  own(() => {
    disposed = true;
    for (const slot of [...pendingPopupTimers.keys()]) clearPendingPopup(slot);
    for (const slot of [...owners.keys()]) setOwner(slot, null);
    clearTimeout(scrollIdleTimer);
    cancelAnimationFrame(pendingFrame);
    cancelAnimationFrame(menuRelease);
    sizes.disconnect();
    observer.disconnect();
  });
  return scheduleReport;
}
