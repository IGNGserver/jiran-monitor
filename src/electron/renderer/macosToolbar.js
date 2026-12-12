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
  main.addEventListener('scroll', () => {
    pane.toggleAttribute('data-scrolled', main.scrollTop > 0);
  }, { passive: true });
}

const switches = { login: 'startAtLogin', hidden: 'startHidden', tray: 'closeToTray', insecure: 'allowInsecureHubHttp' };
const choices = { activity: 'activeDaysWindow', heatmap: 'heatmapMetric', sync: 'hubMode' };
const popups = {
  provider: '[data-limit-provider]',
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
const slots = ['periods', 'usage', 'device', 'calendar', 'filter', 'tools', ...Object.keys(switches), ...Object.keys(choices), ...Object.keys(popups)];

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
  const groupFor = slot => content.querySelector('fluent-radio-group[name="' + choices[slot] + '"]');
  const popup = slot => slot === 'device' ? device : content.querySelector('fluent-dropdown' + popups[slot]);
  const filterButton = () => content.querySelector('.usage-header-bar [data-analysis-toggle], .trends-toolbar [data-analysis-toggle]');
  let lastRequest = '{}';
  let observedHeader;
  let observedPicker;

  bridge.onDeviceMenuTracking(open => {
    document.getElementById('app').toggleAttribute('data-popup-open', open);
    if (!open) document.dispatchEvent(new Event('toggle'));
  });

  bridge.onToolbarAction((slot, value) => {
    if (!controlsAvailable() || !body.hasAttribute('data-native-glass-' + slot)) return;
    if (slot !== 'filter') content.querySelector('#analysis-filter-panel:popover-open')?.hidePopover();
    if (Object.hasOwn(switches, slot)) {
      const control = toggle(slot);
      if (control && !control.disabled && control.checked !== value) control.click();
      requestAnimationFrame(report);
    } else if (Object.hasOwn(choices, slot)) {
      const group = groupFor(slot);
      const radio = group && [...group.querySelectorAll('fluent-radio')].find(item => item.value === value);
      if (radio && !radio.disabled && group.value !== value) radio.click();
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
    } else if (slot === 'periods') {
      const radio = [...periods.querySelectorAll('fluent-radio')].find(item => item.value === value);
      if (value === 'custom' && radio) calendar.click();
      else if (radio && periods.value !== value) radio.click();
    }
  });

  function layouts() {
    const next = {};
    if (!body.hasAttribute('data-native-glass-sidebar') || !controlsAvailable()) return next;
    // AppKit popovers and menus stack above the toolbar. For a renderer
    // fallback, retire only slots actually covered by its top-layer panel.
    const covers = [...document.querySelectorAll('fluent-listbox:popover-open, #analysis-filter-panel:popover-open, .row-action-menu[open] .row-action-popover')]
      .map(node => node.getBoundingClientRect());
    const preference = document.documentElement.dataset.motion;
    const interactive = preference === 'full' || (preference !== 'reduce' && !motion.matches);
    function add(slot, element, details) {
      if (!element || !details.label || element.matches(':focus-visible')) return;
      const { x, y, width, height } = element.getBoundingClientRect();
      if (covers.some(r => r.left < x + width && r.right > x && r.top < y + height && r.bottom > y)) return;
      if (height > 0 && height <= 46 && width > 0 && element.scrollWidth <= element.clientWidth + 1) {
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
      add('periods', periods, {
        items: [...periods.querySelectorAll('fluent-radio')].map(item => ({
          value: item.value, title: item.closest('label').textContent.trim()
        })),
        selected: periods.getAttribute('value'), label: periods.getAttribute('aria-label'), interactive
      });
      addPopup('device', device);
      add('calendar', calendar, { label: calendar.getAttribute('aria-label') });
    }
    // Never float a scrolling control over the fixed header, a clipped
    // settings section or an open dialog. The DOM keeps its layout slot.
    const viewport = main.getBoundingClientRect();
    function visible(control) {
      if (!control || control.disabled || control.closest('[inert], [hidden], .hidden') || control.matches(':focus-within')) return false;
      const bounds = control.getBoundingClientRect();
      return bounds.height > 0 && bounds.top >= viewport.top && bounds.bottom <= Math.min(innerHeight, viewport.bottom)
        && bounds.left >= viewport.left && bounds.right <= viewport.right;
    }
    for (const slot of Object.keys(popups)) {
      const field = popup(slot);
      if (visible(field)) addPopup(slot, field);
    }
    for (const slot of Object.keys(switches)) {
      const control = toggle(slot);
      if (!visible(control)) continue;
      const label = document.getElementById(control.getAttribute('aria-labelledby'));
      add(slot, control, { label: label?.textContent.trim(), checked: control.checked });
    }
    for (const slot of Object.keys(choices)) {
      const control = groupFor(slot);
      if (!visible(control)) continue;
      add(slot, control, {
        label: control.getAttribute('aria-label'), selected: control.value, interactive,
        items: [...control.querySelectorAll('fluent-radio')].map(item => ({
          value: item.value, title: item.closest('label').textContent.trim()
        }))
      });
    }
    const bar = usageBar();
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
    const pane = document.querySelector('.mac-workspace');
    if (observedPicker && pane && bar) {
      const rect = observedPicker.getBoundingClientRect();
      const y = Math.max(rect.top, bar.getBoundingClientRect().bottom);
      const bottom = Math.min(rect.bottom, innerHeight);
      const height = bottom - y;
      if (rect.width > 0 && height >= 1) {
        const radius = parseFloat(getComputedStyle(observedPicker).borderTopLeftRadius);
        const clippedTop = y > rect.top;
        const clippedBottom = bottom < rect.bottom;
        next.tools = { x: rect.x, y, width: rect.width, height, radius: clippedTop || clippedBottom ? 0 : radius, label: 'tool-picker' };
        const origin = pane.getBoundingClientRect();
        pane.style.setProperty('--tool-material-x', (rect.x - origin.x) + 'px');
        pane.style.setProperty('--tool-material-y', (y - origin.y) + 'px');
        pane.style.setProperty('--tool-material-width', rect.width + 'px');
        pane.style.setProperty('--tool-material-height', height + 'px');
        pane.style.setProperty('--tool-material-top-radius', (clippedTop ? 0 : radius) + 'px');
        pane.style.setProperty('--tool-material-bottom-radius', (clippedBottom ? 0 : radius) + 'px');
      }
    }
    return next;
  }

  function report() {
    const picker = content.querySelector('.tool-picker');
    if (picker !== observedPicker) {
      if (observedPicker) sizes.unobserve(observedPicker);
      if (picker) sizes.observe(picker);
      observedPicker = picker;
    }
    const header = usageBar();
    if (header !== observedHeader) {
      if (observedHeader) sizes.unobserve(observedHeader);
      if (header) sizes.observe(header);
      observedHeader = header;
    }
    const next = layouts();
    const key = JSON.stringify([innerWidth, innerHeight, next]);
    if (key === lastRequest) return;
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
    if (observedPicker || content.querySelector('fluent-switch, fluent-radio-group, fluent-dropdown, [data-analysis-toggle]')) report();
  }, { passive: true });
  window.addEventListener('resize', report);
  document.addEventListener('toggle', report, true);
  for (const type of ['focusin', 'focusout']) {
    document.addEventListener(type, event => {
      if (event.target.closest?.('#customRangeBtn, [data-analysis-toggle], fluent-switch, fluent-radio-group, fluent-dropdown')) requestAnimationFrame(report);
    });
  }
  motion.addEventListener('change', report);
  return report;
}
