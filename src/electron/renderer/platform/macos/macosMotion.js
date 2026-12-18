// Only patch explicit layout boundaries. Controls, forms and tables are atomic:
// a custom element can change its own light DOM after upgrade.
const regions = [
  '.overview-primary', '.overview-history', '.overview-days', '.overview-calendar',
  '.overview-workspace', '.overview-activity', '.overview-health', '.overview-breakdowns',
  '.panel', '.usage-header-bar', '.usage-tabpanel', '.usage-metric-strip',
  '.view-toolbar:has(> .model-search-field)', '.model-toolbar', '.model-toolbar-actions',
  '.usage-table', '.home-sparkline-head', '.home-sparkline-pills', '.trends-toolbar'
].join(',');
const inputs = new WeakMap();
let previousView;
// Settings category switches on macOS are instantaneous so form cards never
// fade behind opaque native AppKit pop-up buttons and switches.
export function revealSection() {}

// The shared chart tooltip lives on body, outside the scrolling page.
// A stationary pointer need not send a move when its chart scrolls away.
function installChartTipDismissal(content, interruptReading) {
  function dismiss() {
    const tip = document.getElementById('chartTip');
    if (tip && !tip.classList.contains('hidden')) tip.classList.add('hidden');
  }
  content.addEventListener('pointerout', event => {
    const hit = event.target.closest?.('[data-tip]');
    if (hit && !hit.contains(event.relatedTarget)) dismiss();
  });
  document.addEventListener('scroll', event => {
    dismiss();
    if (event.target?.matches?.('.main') || content.contains(event.target)) interruptReading();
  }, { capture: true, passive: true });
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('beforetoggle', dismiss, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') dismiss();
  }, true);
  // A resize can move the pointer over an entirely different card.
  // End pending reveals before changing layouts or leaving the window.
  function interrupt() {
    dismiss();
    interruptReading();
  }
  window.addEventListener('blur', interrupt);
  window.addEventListener('resize', interrupt);
  // AppKit can resize just the reading pane without a DOM pointer or
  // window resize event. Retire the old chart coordinates before paint.
  new MutationObserver(interrupt).observe(document.body, { attributeFilter: ['data-sidebar-collapsed'] });
  return dismiss;
}

// AppKit controls are siblings of the web view. Changing the position of
// a web view ancestor would leave those controls behind during navigation.
export function installMacMotion() {
  const content = document.getElementById('content');
  if (!content) return;
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  const opaque = matchMedia('(prefers-contrast: more), (forced-colors: active), (prefers-reduced-transparency: reduce)');
  const motionEnabled = () => document.documentElement.dataset.motion !== 'reduce' && !system.matches && !opaque.matches
    && !document.documentElement.dataset.surfaceTransition && !document.documentElement.hasAttribute('data-theme-veil');
  const active = new Set();
  // Let the first interruption settle quickly. During continuous navigation
  // or scrolling, show new data at full contrast without another opacity dip.
  const settleMs = 150;
  let settleUntil = 0;
  const dismissChartTip = installChartTipDismissal(content, () => {
    settleUntil = performance.now() + settleMs;
    if (active.size) stopReadingMotion();
  });
  let previous;
  let settingsSection;

  function stopReadingMotion() {
    for (const animation of active) animation.cancel();
    active.clear();
  }

  function reveal(element, duration, keepSummary = false) {
    const interrupted = active.size > 0;
    stopReadingMotion();
    if (!element || !motionEnabled()) return;
    const now = performance.now();
    // A short transition can already be finished (or have no visible
    // targets) when the next key repeat arrives. Don't restart a fade.
    const settling = now < settleUntil;
    settleUntil = now + settleMs;
    if (settling) return;
    // Only fade reading content. Even a control-free page can have opaque
    // cards, pinned cells and focus rings that must never fade with the data.
    const regions = element.querySelectorAll(
      '.panel-title, .usage-metric-card > strong, .summary-chip > strong, .chart-svg, '
      + '.panel > .token-mix, .panel > .share-list, .limit-windows'
    );
    for (const region of regions) {
      if (keepSummary && region.closest('.usage-tabpanel > .usage-metric-strip')) continue;
      if (region.closest('[hidden], .hidden, .trends-toolbar, .model-toolbar, .model-compare-bar, :focus')
        || region.querySelector(':focus, button, input, a, summary, fluent-button, fluent-dropdown, fluent-switch, fluent-radio-group')) continue;
      const animation = region.animate([{ opacity: interrupted ? 0.92 : 0.8 }, { opacity: 1 }], {
        duration: interrupted ? 80 : duration, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)'
      });
      active.add(animation);
      animation.onfinish = animation.oncancel = () => active.delete(animation);
    }
  }

  function syncMotion() {
    if (!motionEnabled()) {
      settleUntil = 0;
      stopReadingMotion();
    }
  }
  system.addEventListener('change', syncMotion);
  opaque.addEventListener('change', syncMotion);
  const observer = new MutationObserver(syncMotion);
  observer.observe(document.documentElement, { attributeFilter: ['data-motion', 'data-theme-veil', 'data-surface-transition'] });

  content.addEventListener('workspace-rendered', ({ detail: { view, quiet } }) => {
    dismissChartTip();
    const panel = view === 'usage' && content.querySelector('.usage-tabpanel');
    const tab = panel ? panel.getAttribute('aria-labelledby') : '';
    const detail = Boolean(panel && panel.querySelector('.model-detail-view, .session-detail-view'));
    const selected = content.querySelector('[data-select-tool][aria-pressed="true"], [data-select-device][aria-current="true"]');
    const selection = selected?.dataset.selectTool || selected?.dataset.selectDevice;
    const last = previous;
    previous = { view, tab, detail, selection };
    settingsSection = content.querySelector('.settings-sections > :not([hidden])')?.id;

    if (!last || quiet) return;
    if (last.view !== view) {
      reveal(panel || content, 130);
    } else if (tab && last.tab && (last.tab !== tab || last.detail !== detail)) {
      reveal(panel, 115, !detail && !last.detail);
    } else if (selection && last.selection && selection !== last.selection) {
      reveal(content.querySelector(':is(.tools-layout, .devices-layout) > .panel:last-child'), 125);
    }
  });

  content.addEventListener('settings-section-change', ({ target }) => {
    if (settingsSection === target.id) return;
    settingsSection = target.id;
    reveal(target, 140);
  });
}

function identity(node) {
  if (node.classList.contains('notice')) return 'notice';
  return node.localName + ':' + (node.id || node.dataset.rowKey || node.classList[0] || '');
}

// Committing marked text changes the value attribute in the template, but
// replacing the focused field would discard the IME session and undo stack.
function keepSearchField(current, next) {
  if (!next.matches('label.model-search-field')) return false;
  const field = current.querySelector('input[type=search]');
  const incoming = next.querySelector('input[type=search]');
  if (!field || !incoming || field.id !== incoming.id || field.value !== incoming.value) return false;
  field.defaultValue = incoming.defaultValue;
  return current.isEqualNode(next);
}

function patchTabs(current, next) {
  if (current.getAttribute('aria-label') !== next.getAttribute('aria-label')) return false;
  const tabs = [...current.querySelectorAll('[data-usage-tab]')];
  const options = [...next.querySelectorAll('[data-usage-tab]')];
  if (tabs.length !== options.length || tabs.some((tab, i) =>
    tab.id !== options[i].id || tab.textContent !== options[i].textContent)) return false;
  tabs.forEach((tab, i) => {
    const active = options[i].classList.contains('active');
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  return true;
}

function patchRegions(parent, source) {
  const available = new Map();
  for (const child of parent.children) {
    const key = identity(child);
    if (!available.has(key)) available.set(key, []);
    available.get(key).push(child);
  }
  let cursor = parent.firstElementChild;
  for (const next of [...source.children]) {
    const current = available.get(identity(next))?.shift();
    let node = current;
    if (next.matches(regions) && ![...next.childNodes].some(n => n.nodeType === 3 && n.data.trim())) {
      // Only layout wrappers are reconciled. Preserve runtime state on their children.
      if (!current) {
        node = next.cloneNode(false);
      } else {
        for (const name of current.getAttributeNames()) {
          if (!next.hasAttribute(name)) current.removeAttribute(name);
        }
        for (const { name, value } of next.attributes) {
          if (current.getAttribute(name) !== value) current.setAttribute(name, value);
        }
      }
      if (current && next.querySelector(':scope > .range-status, :scope > .loading-stack')) {
        node.style.minHeight = Math.min(node.offsetHeight, innerHeight) + 'px';
      }
      patchRegions(node, next);
    } else {
      // Capture pristine template bytes before the element connects to Chromium.
      const input = next.outerHTML;
      if (!current || inputs.get(current) !== input) {
        if (!current || !(next.matches('tm-tablist.page-tabs') ? patchTabs(current, next) : keepSearchField(current, next))) {
          node = next;
        }
        inputs.set(node, input);
      }
    }
    if (node !== cursor) {
      if (node.parentNode === parent && parent.moveBefore) parent.moveBefore(node, cursor);
      else parent.insertBefore(node, cursor);
    }
    if (current && current !== node) current.remove();
    cursor = node.nextElementSibling;
  }
  for (const rest of available.values()) for (const node of rest) node.remove();
}

// The shared renderer calls this synchronously before restoring focus and scroll.
// Reading fades run separately after the workspace has been reconciled.
export function commitContent(root, html, { view }, prepare) {
  const navigation = view !== previousView;
  previousView = view;
  if (view === 'settings') {
    root.innerHTML = html;
  } else {
    const template = document.createElement('template');
    template.innerHTML = html;
    prepare?.(template.content);
    if (navigation) {
      const fragment = document.createDocumentFragment();
      patchRegions(fragment, template.content);
      root.replaceChildren(fragment);
    } else {
      patchRegions(root, template.content);
    }
  }
}
