// Only patch explicit layout boundaries. Controls, forms and tables are atomic:
// a custom element can change its own light DOM after upgrade.
const regions = [
  '.overview-workspace', '.overview-activity', '.overview-health', '.overview-breakdowns',
  '.panel', '.usage-header-bar', '.usage-tabpanel', '.usage-metric-strip',
  '.model-toolbar', '.model-toolbar-actions', '.usage-table', '.home-sparkline-head', '.home-sparkline-pills', '.trends-toolbar'
].join(',');
const inputs = new WeakMap();
let previousView;
let previousTab;
const running = new Set();

function fade(node, duration) {
  const animation = node.animate([{ opacity: 0.62 }, { opacity: 1 }], { duration, easing: 'ease-out' });
  running.add(animation);
  animation.oncancel = animation.onfinish = () => running.delete(animation);
}

// Settings category switches on macOS are instantaneous so form cards never
// fade behind opaque native AppKit pop-up buttons and switches.
export function revealSection() {}

function motionEnabled() {
  const root = document.documentElement;
  return root.dataset.motion !== 'reduce' && !root.dataset.surfaceTransition
    && !root.hasAttribute('data-theme-veil') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function identity(node) {
  if (node.classList.contains('notice')) return 'notice';
  return node.localName + ':' + (node.id || node.dataset.rowKey || node.classList[0] || '');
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

function patchRegions(parent, source, changed) {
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
        changed.push(node);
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
      patchRegions(node, next, current ? changed : []);
    } else {
      // Capture pristine template bytes before the element connects to Chromium.
      const input = next.outerHTML;
      if (!current || inputs.get(current) !== input) {
        if (!current || !next.matches('tm-tablist.page-tabs') || !patchTabs(current, next)) {
          node = next;
          changed.push(node);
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
// A changed block starts partially visible. The page never fades through an empty frame.
export function commitContent(root, html, { view, quiet, tab }) {
  const navigation = view !== previousView;
  const tabChange = view === 'usage' && previousTab !== tab;
  const animate = previousView && !quiet && motionEnabled();
  previousView = view;
  previousTab = tab;
  if (!quiet) {
    for (const animation of running) animation.cancel();
    running.clear();
  }
  const changed = [];
  if (view === 'settings') {
    root.innerHTML = html;
  } else {
    const template = document.createElement('template');
    template.innerHTML = html;
    if (navigation) {
      const fragment = document.createDocumentFragment();
      patchRegions(fragment, template.content, changed);
      root.replaceChildren(fragment);
    } else {
      patchRegions(root, template.content, changed);
    }
  }
  if (!animate) return;
  for (const node of changed) {
    if (node.matches('.usage-header-bar, .trends-toolbar, .toolbar-row, .range-status, .loading-stack, fluent-radio-group, fluent-dropdown, fluent-switch')) continue;
    if (node.closest('.usage-table') && changed.length > 12) continue;
    fade(node, navigation ? 180 : tabChange ? 160 : 140);
  }
}
