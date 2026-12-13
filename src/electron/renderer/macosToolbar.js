// Keep both the unified and split macOS toolbars outside the reading scrollport.
// .main remains the shared renderer's scroll owner, including during quiet refreshes.
export function installMacWorkspace() {
  const main = document.querySelector('.main');
  const title = main.querySelector('.topbar');
  const scope = main.querySelector('.scope-commandbar');
  const device = document.getElementById('deviceFilter');
  const pane = document.createElement('div');
  pane.className = 'mac-workspace';
  const toolbar = document.createElement('div');
  toolbar.className = 'mac-toolbar';
  const wide = matchMedia('(width > 860px)');

  // Hide the redundant device picker in single-device local mode so the unified
  // toolbar stays a calm single 52pt row; reveal automatically in multi-device
  // fleets or whenever an explicit device filter is active.
  function syncSingleDeviceScope() {
    if (!scope || !device) return;
    const options = device.querySelectorAll('fluent-option');
    const selected = device.value || device.querySelector('fluent-option[selected]')?.getAttribute('value') || '';
    const singleDevice = options.length <= 2 && (!selected || selected === 'scope:all');
    scope.toggleAttribute('data-single-device', singleDevice);
  }

  function arrange() {
    if (wide.matches && !pane.isConnected) {
      main.before(pane);
      pane.append(toolbar);
      toolbar.moveBefore(title, null);
      toolbar.moveBefore(scope, null);
      pane.moveBefore(main, null);
    } else if (!wide.matches && pane.isConnected) {
      main.moveBefore(scope, main.firstChild);
      main.moveBefore(title, scope);
      pane.parentNode.moveBefore(main, pane);
      pane.remove();
    }
    syncSingleDeviceScope();
  }
  arrange();
  wide.addEventListener('change', arrange);

  if (device) {
    const deviceObserver = new MutationObserver(syncSingleDeviceScope);
    deviceObserver.observe(device, { childList: true, subtree: true, attributes: true, attributeFilter: ['selected', 'value'] });
    device.addEventListener('change', syncSingleDeviceScope);
  }

  // Chromium can focus an off-screen sort button underneath a sticky name.
  // Honor its scroll margin without moving the reading pane or the drawer.
  document.addEventListener('focusin', event => {
    const button = event.target.closest?.('.model-workspace-table .table-sort, .model-compare-table .icon-text-btn');
    if (button?.matches(':focus-visible')) {
      button.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
    }
  });
  const splitLayout = () => document.body.hasAttribute('data-macos27-style');
  function syncScrollEdge() {
    const scrolled = main.scrollTop > 0;
    pane.toggleAttribute('data-scrolled', scrolled);
    title.toggleAttribute('data-scrolled', splitLayout() && !wide.matches && scrolled);
  }
  main.addEventListener('scroll', syncScrollEdge, { passive: true });
  wide.addEventListener('change', syncScrollEdge);
  syncScrollEdge();

  const content = document.getElementById('content');
  content.addEventListener('workspace-rendered', () => {
    if (splitLayout()) adaptReadingLabels(content);
  });
  // A style change can reuse the current page without a shared render.
  const styleObserver = new MutationObserver(() => {
    syncScrollEdge();
    if (splitLayout()) return adaptReadingLabels(content);
    for (const strip of content.querySelectorAll('.usage-metric-strip[data-long-figure]')) {
      strip.removeAttribute('data-long-figure');
    }
    for (const gap of content.querySelectorAll('wbr.mac-account-break')) gap.remove();
  });
  styleObserver.observe(document.body, { attributes: true, attributeFilter: ['data-macos27-style'] });
}

function adaptReadingLabels(content) {
  // Make room for grouped totals without measuring the page on each refresh.
  // The container decides how many columns fit, including after a zoom change.
  for (const strip of content.querySelectorAll('.usage-metric-strip')) {
    const values = strip.querySelectorAll('.usage-metric-card > strong');
    strip.toggleAttribute('data-long-figure', Array.from(values).some(value => value.textContent.trim().length >= 14));
  }
  // A discretionary break before the domain avoids stranding a short suffix.
  // The original address stays intact for copying and accessibility.
  for (const label of content.querySelectorAll('.home-limit-name, .limit-head .row-name')) {
    if (label.childElementCount) continue;
    const text = label.textContent;
    const at = text.lastIndexOf('@');
    if (at > 0 && at < text.length - 1) {
      const gap = document.createElement('wbr');
      gap.className = 'mac-account-break';
      label.replaceChildren(text.slice(0, at), gap, text.slice(at));
    }
  }
}

// Keep the sidebar footer a single calm status row by default. Expanding shows
// the four sync channels on demand, and error/backoff states surface automatically.
export function installMacSidebarFooter() {
  const foot = document.querySelector('.sidebar-foot');
  const status = document.getElementById('streamStatus');
  const sync = document.getElementById('desktopSyncStatus');
  if (!foot || !status || !sync) return;

  let userToggled = false;
  let userExpanded = false;

  function hasAlert() {
    return Boolean(sync.querySelector('[data-state="error"], [data-state="blocked"], [data-state="backoff"]'));
  }

  function updateDisclosure() {
    const available = !sync.classList.contains('hidden');
    foot.toggleAttribute('data-sync-available', available);
    const expanded = available && (userToggled ? userExpanded : hasAlert());
    foot.toggleAttribute('data-sync-expanded', expanded);
    if (available) {
      status.setAttribute('role', 'button');
      status.setAttribute('tabindex', '0');
      status.setAttribute('aria-controls', 'desktopSyncStatus');
      status.setAttribute('aria-expanded', String(expanded));
    } else {
      status.removeAttribute('role');
      status.removeAttribute('tabindex');
      status.removeAttribute('aria-controls');
      status.removeAttribute('aria-expanded');
    }
  }

  function toggle() {
    if (sync.classList.contains('hidden')) return;
    userToggled = true;
    userExpanded = !foot.hasAttribute('data-sync-expanded');
    updateDisclosure();
  }

  status.addEventListener('click', toggle);
  status.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
    }
  });

  const observer = new MutationObserver(updateDisclosure);
  observer.observe(sync, { attributes: true, subtree: true, attributeFilter: ['class', 'data-state'] });
  updateDisclosure();
}

// Mount official macOS Liquid Glass AppKit/SwiftUI controls across both fixed
// toolbar chrome and in-page tabs, dropdowns, switches, and filter buttons
// (strictly isolated from Classic Vibrancy). The split layout tracks visible
// slots during scrolling. Only the unified layout hands them off until idle.
const switches = {
  style27: 'macos27Style',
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
const prehideSlots = new Set(['periods', 'calendar', 'refresh', 'device', 'usage', 'filter']);
const splitPrehideSlots = ['navigation', 'filter', 'comparebar', ...Object.keys(choices), ...Object.keys(switches), ...Object.keys(popups)];
const navigationKeys = [
  'view', 'usageTab', 'managementSection', 'managementTab', 'selectedModelId', 'selectedSessionId',
  'selectedDeviceId', 'selectedToolId', 'modelCompare', 'period', 'deviceFilter',
  'analysisClient', 'analysisModel', 'analysisProject', 'trendsRange', 'trendsMetric', 'trendsStack',
  'modelSort', 'sessionSort', 'projectSort', 'activeDaysWindow', 'heatmapMetric'
];
const slots = [
  'comparebar', 'usage', 'device', 'calendar', 'filter', 'refresh', 'navigation',
  ...Object.keys(switches), ...Object.keys(choices), ...Object.keys(popups)
];

export function installGlassToolbar(bridge, controlsAvailable, prefs) {
  const body = document.body;
  const content = document.getElementById('content');
  const periods = document.getElementById('periodTabs');
  const device = document.getElementById('deviceFilter');
  const calendar = document.getElementById('customRangeBtn');
  const refresh = document.getElementById('refreshBtn');
  const navigation = document.getElementById('menuToggle');
  const titleBar = document.querySelector('.topbar');
  const scope = document.querySelector('.scope-commandbar');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const usageBar = () => content.querySelector('.usage-header-bar');
  const main = document.querySelector('.main');
  const toggle = slot => content.querySelector('fluent-switch[name="' + switches[slot] + '"]');
  const groupFor = slot => document.querySelector(choices[slot]);
  const popup = slot => slot === 'device' ? device : content.querySelector('fluent-dropdown' + popups[slot]);
  const filterButton = () => content.querySelector('.usage-header-bar [data-analysis-toggle], .trends-toolbar [data-analysis-toggle]');
  let lastRequest = '{}';
  let requestId = 0;
  const rejected = new Set();
  let observedHeader;
  let observedTools;
  let pendingFrame = 0;
  let lastScrollTop = main.scrollTop;
  let scrolling = false;
  let scrollIdleTimer = 0;
  const splitLayout = () => body.hasAttribute('data-macos27-style');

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
  bridge.onDeviceMenuTracking(open => {
    const app = document.getElementById('app');
    cancelAnimationFrame(menuRelease);
    if (open) app.setAttribute('data-toolbar-menu-open', '');
    else menuRelease = requestAnimationFrame(() => {
      app.removeAttribute('data-toolbar-menu-open');
      document.dispatchEvent(new Event('toggle'));
    });
  });

  bridge.onToolbarAction((slot, value) => {
    if (!controlsAvailable() || !body.hasAttribute('data-native-glass-' + slot)) return;
    if (slot !== 'filter') content.querySelector('#analysis-filter-panel:popover-open')?.hidePopover();
    if (slot === 'comparebar') {
      const bar = content.querySelector('.model-compare-bar');
      if (!bar) return;
      const chips = [...bar.querySelectorAll('[data-compare-model]')];
      // A scope change can replace the models before a native click arrives.
      if (!value || value.models?.length !== chips.length
        || chips.some((chip, i) => chip.dataset.compareModel !== value.models[i])) return;
      const button = value.index === 0 ? bar.querySelector('[data-open-compare-drawer]')
        : value.index === 1 ? bar.querySelector('[data-clear-compare]') : chips[value.index - 2];
      if (button && !button.disabled) button.click();
    } else if (Object.hasOwn(switches, slot)) {
      const control = toggle(slot);
      if (control && !control.disabled && Boolean(control.checked) !== value) control.click();
      scheduleReport();
    } else if (Object.hasOwn(choices, slot)) {
      const group = groupFor(slot);
      const radio = group && [...group.querySelectorAll('fluent-radio')]
        .find(item => (item.value || item.getAttribute('value')) === value);
      if (radio && !radio.disabled && !group.disabled) {
        if (slot === 'periods' && value === 'custom') calendar.click();
        else if ((group.value || group.getAttribute('value')) !== value) radio.click();
      }
      scheduleReport();
    } else if (slot === 'usage') {
      const tabs = usageBar()?.querySelectorAll('[data-usage-tab]') || [];
      Array.from(tabs).find(item => item.dataset.usageTab === value)?.click();
      scheduleReport();
    } else if (slot === 'device' || Object.hasOwn(popups, slot)) {
      const field = popup(slot);
      if (!field || field.disabled || field.closest('[hidden], .hidden, [inert]')) return;
      const index = field.enabledOptions.findIndex(option => (option.value || option.getAttribute('value')) === value);
      if (index >= 0 && field.value !== value) field.selectOption(index, true);
      scheduleReport();
    } else if (slot === 'calendar') {
      calendar.click();
    } else if (slot === 'refresh') {
      if (refresh && !refresh.disabled) refresh.click();
    } else if (slot === 'navigation' && splitLayout() && !main.closest('.mac-workspace')) {
      navigation?.click();
    } else if (slot === 'filter') {
      filterButton()?.click();
    }
  });

  function layouts() {
    const next = {};
    if (body.dataset.windowSurface !== 'liquid-glass' || !controlsAvailable()) return next;
    const compact = !main.closest('.mac-workspace');
    const split = splitLayout();
    if (!compact && !split && !body.hasAttribute('data-native-glass-sidebar')) return next;
    const handoff = scrolling && !split;
    const viewport = main.getBoundingClientRect();
    // The compact split title stays above scrolling content. AppKit views
    // live outside Chromium's stacking order, so clip at its actual edge.
    const compactTitle = compact && split && titleBar;
    const clipTop = compactTitle ? compactTitle.getBoundingClientRect().bottom : viewport.top;
    // AppKit popovers and menus stack above the toolbar. For a renderer
    // fallback, retire only slots actually covered by its top-layer panel.
    const covers = [...document.querySelectorAll('fluent-listbox:popover-open, #analysis-filter-panel:popover-open, .row-action-menu[open] .row-action-popover')]
      .map(node => node.getBoundingClientRect());
    const preference = document.documentElement.dataset.motion;
    const interactive = preference !== 'reduce' && (!motion.matches || (!split && preference === 'full'));

    function add(slot, element, details) {
      if (!element || !details.label) return;
      const { x, y, width, height } = element.getBoundingClientRect();
      // In compact windows the entire toolbar scrolls, and a wide,
      // horizontally scrollable group must stay in the renderer.
      const top = slot === 'navigation' || slot === 'refresh' ? viewport.top : clipTop;
      if (compact && (handoff || y < Math.max(0, top) || y + height > Math.min(viewport.bottom, innerHeight)
        || x < viewport.left || x + width > viewport.right || element.closest('[inert]'))) return;
      if (covers.some(r => r.left < x + width && r.right > x && r.top < y + height && r.bottom > y)) return;
      // A native pop-up truncates its selection even if the listbox is wider.
      const fits = element.matches('fluent-dropdown') || element.scrollWidth <= element.clientWidth + 1;
      if (height > 0 && height <= (slot === 'comparebar' ? 64 : 46) && width > 0 && fits) {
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
      const selected = field.value
        || selectedOption?.value
        || selectedOption?.getAttribute('value')
        || items[0]?.value
        || '';
      if (!items.length || !selected) return;
      add(slot, field, {
        label: field.getAttribute('aria-label') || field.closest('label')?.querySelector('span')?.textContent.trim(),
        items,
        selected
      });
    }

    if (compactTitle && navigation && !navigation.matches(':focus-visible')) {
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

    // Never float a scrolling control over the header or a clipped section.
    const bar = usageBar();
    const readingTop = Math.max(viewport.top, bar?.getBoundingClientRect().bottom ?? viewport.top);
    function visible(control, includeDisabled = false) {
      if (handoff) return false;
      if (!control || (!includeDisabled && control.disabled) || control.closest('[inert], [hidden], .hidden')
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
    if ((split || !compact) && visible(comparison)) {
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

    for (const slot of Object.keys(choices)) {
      const control = groupFor(slot);
      if (control === periods ? periods.classList.contains('hidden') : !visible(control)) continue;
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

  function slotPresent(slot) {
    if (slot === 'refresh') return Boolean(refresh && !refresh.classList.contains('hidden'));
    if (slot === 'periods') return Boolean(periods && !periods.classList.contains('hidden'));
    if (slot === 'device') return deviceSlotVisible();
    if (slot === 'calendar') return Boolean(calendar && !calendar.classList.contains('hidden') && !periods.classList.contains('hidden'));
    if (slot === 'usage') return Boolean(usageBar()?.querySelector('.page-tabs'));
    if (slot === 'filter') return Boolean(usageBar()?.querySelector('[data-analysis-toggle]'));
    return false;
  }

  function flushReport(force = false) {
    pendingFrame = 0;
    const header = usageBar();
    if (header !== observedHeader) {
      if (observedHeader) sizes.unobserve(observedHeader);
      if (header) sizes.observe(header);
      observedHeader = header;
    }
    const split = splitLayout();
    const tools = split ? content.querySelector(header ? '.model-toolbar' : '.trends-toolbar') : null;
    if (tools !== observedTools) {
      if (observedTools) sizes.unobserve(observedTools);
      if (tools) sizes.observe(tools);
      observedTools = tools;
    }
    // Account for wrapping, localization and zoom when keeping keyboard
    // focus clear of the pinned search row. These do not change on scroll.
    const pinned = tools && getComputedStyle(tools).position === 'sticky';
    body.toggleAttribute('data-mac-pinned-trends', Boolean(pinned && !header));
    if (tools || (header && split)) {
      const tabsHeight = (header?.offsetHeight || 0) + 'px';
      const toolsHeight = pinned ? tools.offsetHeight + 'px' : '0px';
      if (main.style.getPropertyValue('--mac-tabs-height') !== tabsHeight) main.style.setProperty('--mac-tabs-height', tabsHeight);
      if (main.style.getPropertyValue('--mac-tools-height') !== toolsHeight) main.style.setProperty('--mac-tools-height', toolsHeight);
    } else if (main.style.getPropertyValue('--mac-tools-height')) {
      main.style.removeProperty('--mac-tabs-height');
      main.style.removeProperty('--mac-tools-height');
    }
    const next = layouts();
    const key = JSON.stringify([innerWidth, innerHeight, split, next]);
    if (force !== true && key === lastRequest) return;
    lastRequest = key;
    const request = ++requestId;
    // Suppress the first fallback paint only while an eligible native view
    // is being mounted. A clipped slot or a failed request stays usable.
    const pending = split ? splitPrehideSlots.filter(slot => next[slot]
      && !rejected.has(slot) && !body.hasAttribute('data-native-glass-' + slot)) : [];
    if (pending.length) body.setAttribute('data-mac-pending-controls', pending.join(' '));
    else body.removeAttribute('data-mac-pending-controls');
    for (const slot of slots) {
      if (!next[slot]) {
        rejected.delete(slot);
        body.removeAttribute('data-native-glass-' + slot);
        if (prehideSlots.has(slot)) {
          body.toggleAttribute('data-native-glass-fallback-' + slot, slotPresent(slot));
        }
      } else if (prehideSlots.has(slot)) {
        body.removeAttribute('data-native-glass-fallback-' + slot);
      }
    }
    bridge.setGlassToolbar(next).catch(() => []).then(attached => {
      if (request !== requestId) return;
      rejected.clear();
      body.removeAttribute('data-mac-pending-controls');
      for (const slot of slots) {
        const isAttached = attached.includes(slot);
        if (split && next[slot] && !isAttached) rejected.add(slot);
        body.toggleAttribute('data-native-glass-' + slot, isAttached);
        if (prehideSlots.has(slot)) {
          body.toggleAttribute('data-native-glass-fallback-' + slot, slotPresent(slot) && !isAttached);
        }
      }
    });
  }

  // Coalesce DOM mutations and resize notifications into one animation frame
  // so AppKit views never chase mid-hydration layouts across multiple IPC turns.
  function scheduleReport(force = false) {
    if (force === true) {
      if (pendingFrame) cancelAnimationFrame(pendingFrame);
      flushReport(true);
      return;
    }
    if (!pendingFrame) {
      pendingFrame = requestAnimationFrame(() => flushReport(false));
    }
  }

  // The AppKit views and the document have different compositors. Commit
  // user navigation once the shared render has restored scroll and focus,
  // before a synchronous settings write can occupy the main thread.
  let commit;
  function commitBeforePaint() {
    if (!commit) {
      commit = Promise.resolve().then(() => {
        commit = null;
        if (!splitLayout()) return;
        if (pendingFrame) cancelAnimationFrame(pendingFrame);
        flushReport(false);
      });
    }
    return commit;
  }
  content.addEventListener('workspace-rendered', ({ detail }) => {
    if (splitLayout() && !detail.quiet) commitBeforePaint();
  });
  content.addEventListener('settings-section-change', () => {
    if (splitLayout()) commitBeforePaint();
  });

  // A tab click saves the cleared detail and the new route separately.
  // Scope and sort changes can also replace the controls in a single turn.
  // Merge only same-turn navigation patches. Keep the original persistence
  // promise and error handling, even if native layout fails.
  if (prefs) {
    const save = prefs.save.bind(prefs);
    let batch;
    prefs.save = (patch = {}) => {
      if (!splitLayout() || (!batch && !navigationKeys.some(key => Object.hasOwn(patch, key)))) return save(patch);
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
  }

  const sizes = new ResizeObserver(() => scheduleReport());
  for (const node of [periods, device, calendar, refresh, scope, document.querySelector('.mac-toolbar'), titleBar].filter(Boolean)) {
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
  observer.observe(body, { attributes: true, attributeFilter: ['data-native-glass-sidebar', 'data-macos27-style'] });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  main.addEventListener('scroll', () => {
    if (Math.abs(main.scrollTop - lastScrollTop) < 1 && !scrolling) return;
    lastScrollTop = main.scrollTop;
    // All Trends slots belong to its stationary filter row. Resize, focus,
    // popover and render events still reconcile the complete toolbar.
    if (splitLayout() && body.hasAttribute('data-mac-pinned-trends') && observedTools?.isConnected) return;
    const hasScrollingControls = !main.closest('.mac-workspace')
      || Boolean(content.querySelector('fluent-switch, fluent-radio-group, fluent-dropdown, .trends-toolbar [data-analysis-toggle], .model-compare-bar'));
    if (!hasScrollingControls) return;
    if (splitLayout()) {
      // Keep AppKit tracking the same views. Once pinned, identical frames
      // are discarded by flushReport without another trip to the main process.
      scheduleReport();
      return;
    }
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
      if ((splitLayout() && event.target === navigation)
        || event.target.closest?.('.model-compare-bar, .trends-toolbar [data-analysis-toggle], fluent-switch, fluent-radio-group:not(#periodTabs), fluent-dropdown:not(#deviceFilter)')) {
        scheduleReport();
      }
    });
  }
  window.addEventListener('resize', () => scheduleReport());
  document.addEventListener('toggle', () => scheduleReport(), true);
  motion.addEventListener('change', () => scheduleReport());
  return scheduleReport;
}
