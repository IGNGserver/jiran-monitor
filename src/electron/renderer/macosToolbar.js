// Keep the title and scope controls outside the scrollport. .main remains
// the shared renderer's scroll owner, including during a quiet refresh.
export function installMacWorkspace() {
  const main = document.querySelector('.main');
  const title = main.querySelector('.topbar');
  const scope = main.querySelector('.scope-commandbar');
  const pane = document.createElement('div');
  pane.className = 'mac-workspace';
  const wide = matchMedia('(width > 860px)');
  function arrange() {
    if (wide.matches && !pane.isConnected) {
      main.before(pane);
      pane.moveBefore(title, null);
      pane.moveBefore(scope, null);
      pane.moveBefore(main, null);
    } else if (!wide.matches && pane.isConnected) {
      main.moveBefore(scope, main.firstChild);
      main.moveBefore(title, scope);
      pane.parentNode.moveBefore(main, pane);
      pane.remove();
    }
  }
  arrange();
  wide.addEventListener('change', arrange);
  // Chromium can focus an off-screen sort button underneath a sticky name.
  // Honor its scroll margin without moving the reading pane or the drawer.
  document.addEventListener('focusin', event => {
    const button = event.target.closest?.('.model-workspace-table .table-sort, .model-compare-table .icon-text-btn');
    if (button?.matches(':focus-visible')) {
      button.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
    }
  });
  main.addEventListener('scroll', () => {
    pane.toggleAttribute('data-scrolled', main.scrollTop > 0);
  }, { passive: true });
}

const switches = { compare: 'modelCompare', login: 'startAtLogin', hidden: 'startHidden', tray: 'closeToTray', insecure: 'allowInsecureHubHttp' };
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
const slots = ['comparebar', 'usage', 'device', 'calendar', 'filter', ...Object.keys(switches), ...Object.keys(choices), ...Object.keys(popups)];

export function installGlassToolbar(bridge, controlsAvailable) {
  const body = document.body;
  const content = document.getElementById('content');
  const periods = document.getElementById('periodTabs');
  const device = document.getElementById('deviceFilter');
  const calendar = document.getElementById('customRangeBtn');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const usageBar = () => content.querySelector('.usage-header-bar');
  const main = document.querySelector('.main');
  const toggle = slot => content.querySelector('fluent-switch[name="' + switches[slot] + '"]');
  const groupFor = slot => document.querySelector(choices[slot]);
  const popup = slot => slot === 'device' ? device : content.querySelector('fluent-dropdown' + popups[slot]);
  const filterButton = () => content.querySelector('.usage-header-bar [data-analysis-toggle], .trends-toolbar [data-analysis-toggle]');
  let lastRequest = '{}';
  let observedHeader;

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
      if (control && !control.disabled && control.checked !== value) control.click();
      requestAnimationFrame(report);
    } else if (Object.hasOwn(choices, slot)) {
      const group = groupFor(slot);
      const radio = group && [...group.querySelectorAll('fluent-radio')].find(item => item.value === value);
      if (radio && !radio.disabled && !group.disabled) {
        if (slot === 'periods' && value === 'custom') calendar.click();
        else if (group.value !== value) radio.click();
      }
      requestAnimationFrame(report);
    } else if (slot === 'usage') {
      const tabs = usageBar()?.querySelectorAll('[data-usage-tab]') || [];
      Array.from(tabs).find(item => item.dataset.usageTab === value)?.click();
    } else if (slot === 'device' || Object.hasOwn(popups, slot)) {
      const field = popup(slot);
      if (!field || field.disabled || field.closest('[hidden], .hidden, [inert]')) return;
      const index = field.enabledOptions.findIndex(option => option.value === value);
      if (index >= 0 && field.value !== value) field.selectOption(index, true);
      requestAnimationFrame(report);
    } else if (slot === 'calendar') {
      calendar.click();
    } else if (slot === 'filter') {
      filterButton()?.click();
    }
  });

  function layouts() {
    const next = {};
    if (!controlsAvailable()) return next;
    const compact = !main.closest('.mac-workspace');
    if (!compact && body.dataset.windowSurface === 'liquid-glass' && !body.hasAttribute('data-native-glass-sidebar')) return next;
    const viewport = main.getBoundingClientRect();
    // AppKit popovers and menus stack above the toolbar. For a renderer
    // fallback, retire only slots actually covered by its top-layer panel.
    const covers = [...document.querySelectorAll('fluent-listbox:popover-open, #analysis-filter-panel:popover-open, .row-action-menu[open] .row-action-popover')]
      .map(node => node.getBoundingClientRect());
    const preference = document.documentElement.dataset.motion;
    const interactive = preference === 'full' || (preference !== 'reduce' && !motion.matches);
    function add(slot, element, details) {
      if (!element || !details.label || element.matches(':focus-visible')) return;
      const { x, y, width, height } = element.getBoundingClientRect();
      // In compact windows the entire toolbar scrolls, and a wide,
      // horizontally scrollable group must stay in the renderer.
      if (compact && (y < Math.max(0, viewport.top) || y + height > Math.min(viewport.bottom, innerHeight)
        || x < viewport.left || x + width > viewport.right || element.closest('[inert]'))) return;
      if (covers.some(r => r.left < x + width && r.right > x && r.top < y + height && r.bottom > y)) return;
      if (height > 0 && height <= (slot === 'comparebar' ? 64 : 46) && width > 0 && element.scrollWidth <= element.clientWidth + 1) {
        next[slot] = { x, y, width, height, ...details };
      }
    }
    function addPopup(slot, field) {
      const options = [...field.querySelectorAll('fluent-option')];
      // Preserve disabled items, complex lists and custom inputs in the
      // existing menu path rather than presenting an incomplete menu.
      if (field.multiple || field.isCombobox || options.some(option => option.hidden || option.disabled)) return;
      add(slot, field, {
        label: field.getAttribute('aria-label') || field.closest('label')?.querySelector('span')?.textContent.trim(),
        items: options.map(option => ({ value: option.value, title: option.textContent.trim() })),
        selected: field.value
      });
    }
    if (!periods.classList.contains('hidden')) {
      addPopup('device', device);
      add('calendar', calendar, { label: calendar.getAttribute('aria-label') });
    }
    // Never float a scrolling control over the fixed header, a clipped
    // settings section or an open dialog. The DOM keeps its layout slot.
    const bar = usageBar();
    const readingTop = Math.max(viewport.top, bar?.getBoundingClientRect().bottom ?? viewport.top);
    function visible(control, includeDisabled = false) {
      if (!control || (!includeDisabled && control.disabled) || control.closest('[inert], [hidden], .hidden') || control.matches(':focus-within')) return false;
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
      add(slot, control, { label: label?.textContent.trim(), checked: control.checked, interactive,
        ...(slot === 'compare' ? { disabled: Boolean(control.disabled) } : {}) });
    }
    const comparison = content.querySelector('.model-compare-bar');
    if (!compact && visible(comparison)) {
      const chips = [...comparison.querySelectorAll('[data-compare-model]')];
      add('comparebar', comparison, {
        label: comparison.querySelector('.model-compare-bar-items > span').textContent.trim(),
        models: chips.map(chip => chip.dataset.compareModel),
        remove: chips[0]?.title || '',
        clear: comparison.querySelector('[data-clear-compare]')?.textContent.trim() || '',
        start: comparison.querySelector('[data-open-compare-drawer]').textContent.trim()
      });
    }
    for (const slot of Object.keys(choices)) {
      const control = groupFor(slot);
      if (control === periods ? periods.classList.contains('hidden') : !visible(control)) continue;
      // A just-rendered Fluent group already has its value attribute before
      // the element upgrades. Don't drop the native tab during that interval.
      const items = [...control.querySelectorAll('fluent-radio')].map(item => ({
        value: item.value || item.getAttribute('value'), title: item.closest('label').textContent.trim()
      }));
      const selected = control.value || control.getAttribute('value');
      add(slot, control, { label: control.getAttribute('aria-label'), items, selected, interactive });
    }
    const group = bar?.querySelector('.page-tabs');
    if (group) {
      const tabs = [...group.querySelectorAll('[data-usage-tab]')];
      add('usage', group, {
        items: tabs.map(tab => ({ value: tab.dataset.usageTab, title: tab.textContent.trim() })),
        selected: tabs.find(tab => tab.classList.contains('active'))?.dataset.usageTab,
        label: group.getAttribute('aria-label'), interactive
      });
    }
    const filter = filterButton();
    if (filter && (bar || visible(filter))) {
      add('filter', filter, { label: filter.textContent.trim(), active: filter.hasAttribute('data-active') });
    }
    return next;
  }

  function report(force) {
    const header = usageBar();
    if (header !== observedHeader) {
      if (observedHeader) sizes.unobserve(observedHeader);
      if (header) sizes.observe(header);
      observedHeader = header;
    }
    const next = layouts();
    const key = JSON.stringify([innerWidth, innerHeight, next]);
    if (force !== true && key === lastRequest) return;
    lastRequest = key;
    for (const slot of slots) {
      if (!next[slot]) body.removeAttribute('data-native-glass-' + slot);
    }
    bridge.setGlassToolbar(next).catch(() => []).then(attached => {
      if (lastRequest !== key) return;
      for (const slot of slots) body.toggleAttribute('data-native-glass-' + slot, attached.includes(slot));
    });
  }

  const sizes = new ResizeObserver(report);
  for (const node of [periods, device, calendar, document.querySelector('.scope-commandbar'), document.querySelector('.topbar')]) {
    sizes.observe(node);
  }
  const observer = new MutationObserver(report);
  observer.observe(periods, { attributes: true, attributeFilter: ['value', 'class'], childList: true });
  observer.observe(device, { childList: true, subtree: true, attributes: true, attributeFilter: ['title', 'selected'] });
  sizes.observe(content);
  observer.observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'checked', 'disabled', 'selected'] });
  content.addEventListener('change', () => requestAnimationFrame(report));
  observer.observe(body, { attributes: true, attributeFilter: ['data-native-glass-sidebar'] });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  main.addEventListener('scroll', () => {
    if (!main.closest('.mac-workspace') || content.querySelector('fluent-switch, fluent-radio-group, fluent-dropdown, [data-analysis-toggle]')) report();
  }, { passive: true });
  window.addEventListener('resize', report);
  document.addEventListener('toggle', report, true);
  for (const type of ['focusin', 'focusout']) {
    document.addEventListener(type, event => {
      if (event.target.closest?.('.model-compare-bar, #customRangeBtn, [data-analysis-toggle], fluent-switch, fluent-radio-group, fluent-dropdown')) requestAnimationFrame(report);
    });
  }
  motion.addEventListener('change', report);
  return report;
}
